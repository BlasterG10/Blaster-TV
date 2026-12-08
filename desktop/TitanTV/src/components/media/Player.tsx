import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import mpegts from "mpegts.js";
import {
  ArrowLeft,
  Captions,
  ListVideo,
  Proportions,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Star,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";
import { useApp } from "@/stores/app";
import { detailTarget } from "./DetailSheet";
import { useEpg } from "@/stores/epg";
import { isAndroid, isTauri, prewarm, proxify } from "@/lib/net";
import { currentHint, makeCachedLoader, NextChannelPreloader, noteZap, PlayMonitor, zapDirection } from "@/lib/preload";
import { fmtTime, nowNext } from "@/lib/epg";
import { xtreamShortEpg } from "@/lib/xtream";
import { fetchShortEpg } from "@/lib/shortEpg";
import type { EpgProgram, MediaItem, XtreamSource } from "@/lib/types";
import { cn, errMsg, fmtDuration } from "@/lib/utils";
import { PlayerGuide, TrackMenu } from "./PlayerPanels";
import { applyRemembered, readTracks, setAudio, setSub, type TrackState } from "@/lib/tracks";
import { fitLabel, nextFit, videoStyle } from "@/lib/screenFit";
import { captureFocus, focusEl } from "@/lib/spatialNav";

// "ts-alt": canal Xtream pedido en .m3u8 pero reproducido como flujo .ts continuo con
// mpegts.js. Arranca mucho antes (no espera la lista ni un segmento entero de 6–10 s),
// igual que hacen los reproductores nativos tipo Magis.
type Engine = "hls" | "mpegts" | "ts-alt" | "native" | "native-proxy";

const VOD_EXT = /\.(mp4|mkv|avi|mov|webm|m4v|wmv|flv)$/i;

const XTREAM_LIVE_M3U8 = /\/live\/[^/]+\/[^/]+\/\d+\.m3u8$/i;
const tsAltUrl = (url: string) => url.replace(/\.m3u8(\?|$)/i, ".ts$1");

function baseChain(item: MediaItem): Engine[] {
  const path = (item.url ?? "").split("?")[0].toLowerCase();
  if (item.type === "live" && XTREAM_LIVE_M3U8.test(path)) return ["ts-alt", "hls", "native-proxy"];
  if (path.includes(".m3u8")) return ["hls", "native-proxy"];
  if (path.endsWith(".ts")) return ["mpegts", "hls"];
  if (VOD_EXT.test(path)) return ["native", "native-proxy"];
  return item.type === "live" ? ["hls", "mpegts", "native-proxy"] : ["native", "native-proxy", "hls"];
}

// El motor que funcionó con cada fuente se recuerda: el siguiente canal arranca directamente
// con él, sin perder tiempo probando los que ese servidor no admite.
const engineKey = (item: MediaItem) => `titan.engine.${item.sourceId}.${item.type === "live" ? "live" : "vod"}`;
function engineChain(item: MediaItem): Engine[] {
  const chain = baseChain(item);
  let won: string | null = null;
  try {
    won = localStorage.getItem(engineKey(item));
  } catch {
    /* sin almacenamiento */
  }
  const i = won ? chain.indexOf(won as Engine) : -1;
  return i > 0 ? [chain[i], ...chain.filter((_, j) => j !== i)] : chain;
}
// Tiempo medio de arranque (media móvil) por fuente y motor: si ese servidor suele tardar, el motor
// recibe más margen antes de pasar al siguiente (en vez de abandonar un canal que iba a entrar).
const startKey = (item: MediaItem, e: Engine) => `titan.startms.${item.sourceId}.${e}`;
function avgStartMs(item: MediaItem, e: Engine): number {
  try {
    return Number(localStorage.getItem(startKey(item, e))) || 0;
  } catch {
    return 0;
  }
}
function recordStartMs(item: MediaItem, e: Engine, ms: number) {
  try {
    const prev = avgStartMs(item, e);
    localStorage.setItem(startKey(item, e), String(Math.round(prev ? prev * 0.7 + ms * 0.3 : ms)));
  } catch {
    /* sin almacenamiento */
  }
}
/** Margen antes de abandonar el motor: nunca menor que el fijo de siempre, hasta un tope. */
function engineTimeoutMs(item: MediaItem, e: Engine, base: number, cap: number): number {
  const avg = avgStartMs(item, e);
  return avg ? Math.max(base, Math.min(cap, Math.round(avg * 2.5 + 1000))) : base;
}
function rememberEngine(item: MediaItem, e: Engine) {
  try {
    localStorage.setItem(engineKey(item), e);
  } catch {
    /* sin almacenamiento */
  }
}

// Ajustes adaptativos: menos búfer en Android/TV y equipos con poca RAM,
// manteniendo una subida rápida de calidad cuando la conexión lo permite.
const deviceMemoryGb = typeof navigator === "undefined" ? undefined : (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
const lowMemoryDevice = isAndroid() || (deviceMemoryGb != null && deviceMemoryGb <= 2);
// hls.js reutiliza lo que la precarga del siguiente canal dejó completo (lista y primer fragmento).
const CachedLoader = makeCachedLoader(Hls);
const HLS_CONFIG: Partial<Hls["config"]> = {
  enableWorker: true,
  lowLatencyMode: false,
  startFragPrefetch: true, // pide el primer segmento mientras se prepara el decodificador
  testBandwidth: false,
  startLevel: -1,
  // Estimación inicial alta para arrancar en buena calidad y bajar sólo si hace falta.
  abrEwmaDefaultEstimate: lowMemoryDevice ? 2_000_000 : 3_000_000,
  // Reacciona rápido a la subida de ancho de banda y tarde a bajarlo: menos cambios de calidad (menos cortes).
  abrEwmaFastLive: lowMemoryDevice ? 3 : 4,
  abrEwmaSlowLive: lowMemoryDevice ? 9 : 12,
  abrEwmaFastVoD: lowMemoryDevice ? 3 : 4,
  abrEwmaSlowVoD: lowMemoryDevice ? 9 : 12,
  abrBandWidthFactor: 0.9,
  abrBandWidthUpFactor: 0.7,
  capLevelToPlayerSize: true, // no decodificar 4K en una pantalla 1080p
  // Más colchón por delante: absorbe tirones de red sin pausar la imagen (VOD y directo).
  maxBufferLength: lowMemoryDevice ? 12 : 20,
  maxMaxBufferLength: lowMemoryDevice ? 24 : 40,
  maxBufferSize: (lowMemoryDevice ? 16 : 30) * 1000 * 1000,
  backBufferLength: lowMemoryDevice ? 6 : 10,
  maxStarvationDelay: 4,
  liveDurationInfinity: true,
  liveSyncDurationCount: 3,
  liveMaxLatencyDurationCount: 8,
  highBufferWatchdogPeriod: 1, // vigila el búfer cada segundo y reanuda sin esperas
  nudgeOffset: 0.2,
  nudgeMaxRetry: 10,
  maxBufferHole: 0.4,
  manifestLoadingTimeOut: 8000,
  manifestLoadingMaxRetry: 2,
  levelLoadingTimeOut: 8000,
  levelLoadingMaxRetry: 3,
  fragLoadingTimeOut: 12000,
  fragLoadingMaxRetry: 6,
  fragLoadingRetryDelay: 300,
  appendErrorMaxRetry: 3,
};

export function Player() {
  const { item, queue } = useApp((s) => s.player);
  const open = !!item;
  const [guideOpen, setGuideOpen] = useState(false);
  const guideOpenRef = useRef(guideOpen);
  guideOpenRef.current = guideOpen;
  // Al cerrar el reproductor el foco vuelve a la tarjeta/canal desde el que se abrió.
  const restoreFocus = useRef<(() => void) | null>(null);
  if (open && !restoreFocus.current) restoreFocus.current = captureFocus();
  useEffect(() => {
    if (!open && restoreFocus.current) {
      restoreFocus.current();
      restoreFocus.current = null;
    }
  }, [open]);
  // Botón atrás (Android / navegador) cierra el reproductor
  useEffect(() => {
    if (!open) return;
    history.pushState({ titanPlayer: true }, "");
    const onPop = () => {
      if (guideOpenRef.current) {
        setGuideOpen(false);
        history.pushState({ titanPlayer: true }, "");
      } else useApp.getState().closePlayer();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [open]);
  // La guía sigue abierta al cambiar de canal (como en Magis).
  useEffect(() => {
    if (!open) setGuideOpen(false);
  }, [open]);
  if (!item) return null;
  if (nativePlayer() && item.url) return <NativePlayer key={item.key} item={item} queue={queue} />;
  return <PlayerInner key={item.key} item={item} queue={queue} guideOpen={guideOpen} setGuideOpen={setGuideOpen} />;
}

// ---------------------------------------------------------------------------
// Android / Fire TV: reproductor nativo Media3 (ExoPlayer), el mismo motor que Magis TV.
// Arranca mucho más rápido que reproducir dentro del WebView. La app web le pasa la lista
// del grupo para cambiar de canal con ↑/↓ y, al volver, guarda el historial.
interface TitanNativeApi {
  play(json: string): boolean;
  epg?(index: number, json: string): void;
}
type NativeProg = { t: string; s: number; e: number } | null;
const toNative = (p?: EpgProgram): NativeProg => (p ? { t: p.title, s: p.start, e: p.end } : null);
function epgFromIndex(q: MediaItem): EpgProgram[] | undefined {
  if (q.type !== "live" || !q.epgId) return undefined;
  return useEpg.getState().index?.get(q.epgId.toLowerCase());
}
function nativePlayer(): TitanNativeApi | null {
  const n = (window as unknown as { TitanNative?: TitanNativeApi }).TitanNative;
  return n && typeof n.play === "function" ? n : null;
}

// Nombre de canal sin marcas de calidad ni adornos: "ESPN FHD", "ESPN ᴴᴰ" y "ESPN (SD)"
// quedan en "espn", así el reproductor puede probar otro enlace del mismo canal.
// Los números se conservan ("ESPN 2" ≠ "ESPN") y también "+1" (canal con retraso).
const QUALITY = /\b(u?f?hd|uhd|sd|hq|lq|4k|8k|hevc|h\.?26[45]|x26[45]|\d{3,4}[pi]|\d{2}\s?fps|backup|alt(erno)?|op(cion|ción)?\s?\d|raw|vip|multi\s?audio)\b/g;
export function channelKey(title: string): string {
  const t = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[ᴴᴰʜᴅꜰꜱ⁴ᴷ]+/g, " ")
    .toLowerCase()
    .replace(/\+\s?1\b/g, " plus1 ")
    .replace(/[\[\](){}|]/g, " ")
    .replace(QUALITY, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t;
}

// Índice nombre-normalizado → canales, calculado una sola vez por catálogo (2.0.18).
// Antes se recorría todo el catálogo con expresiones regulares cada vez que se abría un canal,
// lo que en el Fire TV retrasaba la apertura del reproductor.
let keyIndex: { src: MediaItem[]; map: Map<string, MediaItem[]> } | null = null;
function channelIndex(all: MediaItem[]): Map<string, MediaItem[]> {
  if (keyIndex?.src === all) return keyIndex.map;
  const map = new Map<string, MediaItem[]>();
  for (const c of all) {
    if (!c.url) continue;
    const k = channelKey(c.title);
    if (k.replace(/[^a-z0-9]/g, "").length < 3) continue;
    const b = map.get(k);
    if (!b) map.set(k, [c]);
    else if (b.length < 8) b.push(c);
  }
  keyIndex = { src: all, map };
  return map;
}

/** Prepara el índice de canales en un momento tranquilo, antes de abrir el primer canal. */
export function warmChannelIndex(): void {
  const all = useApp.getState().catalog?.live;
  if (!all?.length || keyIndex?.src === all) return;
  const run = () => {
    try {
      channelIndex(all);
    } catch {
      /* se calculará al abrir */
    }
  };
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  if (ric) ric(run, { timeout: 4000 });
  else window.setTimeout(run, 1500);
}

function alternatesFor(list: MediaItem[]): Map<string, { t: string; u: string }[]> {
  const out = new Map<string, { t: string; u: string }[]>();
  const all = useApp.getState().catalog?.live ?? [];
  if (!all.length) return out;
  const index = channelIndex(all);
  for (const q of list) {
    if (q.type !== "live" || !q.url) continue;
    const bucket = index.get(channelKey(q.title));
    if (!bucket) continue;
    const alts = bucket.filter((c) => c.key !== q.key && c.url !== q.url).slice(0, 3).map((c) => ({ t: c.title, u: c.url! }));
    if (alts.length) out.set(q.key, alts);
  }
  return out;
}

function NativePlayer({ item, queue }: { item: MediaItem; queue: MediaItem[] }) {
  useEffect(() => {
    const native = nativePlayer();
    const full = (queue.length ? queue : [item]).filter((q) => !!q.url);
    let idx = full.findIndex((q) => q.key === item.key);
    let list = full;
    if (idx < 0) {
      list = [item];
      idx = 0;
    } else if (full.length > 1500) {
      const from = Math.max(0, idx - 750);
      list = full.slice(from, from + 1500);
      idx -= from;
    }
    const resume = useApp.getState().history.find((h) => h.item.key === item.key)?.position ?? 0;
    let alts = new Map<string, { t: string; u: string }[]>();
    try {
      alts = alternatesFor(list);
    } catch (e) {
      console.error("[Titan] enlaces alternos", e);
    }
    const payload = {
      index: idx,
      start: item.type === "live" ? 0 : Math.round(resume * 1000),
      items: list.map((q) => {
        const nn = nowNext(epgFromIndex(q));
        return {
          t: q.title,
          u: q.url,
          ua: q.ua ?? "",
          ref: q.referer ?? "",
          live: q.type === "live",
          g: q.group ?? "",
          p: q.poster ?? "",
          k: q.type,
          ...(q.type === "episode" ? { s: q.seriesTitle ?? "", se: q.season ?? 0, ep: q.episode ?? 0 } : {}),
          ...(alts.has(q.key) ? { alt: alts.get(q.key) } : {}),
          ...(nn.now || nn.next ? { epg: { now: toNative(nn.now), next: toNative(nn.next) } } : {}),
        };
      }),
    };
    // El reproductor nativo pide la guía (actual / siguiente) del canal que muestra.
    // Además de ese canal se resuelven los vecinos de la lista (±) con EPG corta de Xtream, 4 a la vez,
    // y se le envían al reproductor, para que el "AHORA" de la guía de canales salga ya relleno.
    const ew = window as unknown as { __titanEpg?: (i: number) => void };
    let closed = false;
    let focus = idx;
    const pushed = new Set<number>();
    const pushEpg = (i: number, progs?: EpgProgram[]) => {
      if (closed) return;
      const nn = nowNext(progs);
      try {
        nativePlayer()?.epg?.(i, JSON.stringify({ now: toNative(nn.now), next: toNative(nn.next) }));
      } catch {
        /* reproductor cerrado */
      }
    };
    const resolveEpg = async (i: number): Promise<EpgProgram[] | undefined> => {
      const q = list[i];
      if (!q || q.type !== "live") return undefined;
      const fromIdx = epgFromIndex(q);
      if (fromIdx?.length) return fromIdx;
      return fetchShortEpg(q, () => !closed && Math.abs(i - focus) <= 14);
    };
    const prefetchAround = (center: number) => {
      for (let d = 1; d <= 10; d++) {
        for (const j of [center + d, center - d]) {
          if (j < 0 || j >= list.length || pushed.has(j)) continue;
          pushed.add(j);
          resolveEpg(j).then((progs) => progs?.length && pushEpg(j, progs));
        }
      }
    };
    ew.__titanEpg = async (i: number) => {
      const q = list[i];
      if (!q || q.type !== "live") return;
      focus = i;
      const progs = await resolveEpg(i);
      pushEpg(i, progs);
      pushed.add(i);
      prefetchAround(i);
    };
    // Fuentes sin EPG corta (M3U con XMLTV): la guía completa se procesa en un Worker y, al estar
    // lista, se envían al reproductor los canales cercanos al que se está viendo.
    let unsub: (() => void) | undefined;
    let fullTimer = 0;
    const needsFull = list.some((q) => q.type === "live" && useApp.getState().sources.find((x) => x.id === q.sourceId)?.kind !== "xtream");
    if (needsFull) {
      const cat = useApp.getState().catalog;
      const urls = [cat?.epgUrl, ...(cat?.epgUrls ?? [])];
      const sendWindow = () => {
        for (let j = Math.max(0, focus - 30); j < Math.min(list.length, focus + 30); j++) {
          const progs = epgFromIndex(list[j]);
          if (progs?.length) pushEpg(j, progs);
        }
      };
      unsub = useEpg.subscribe((st, prev) => {
        if (st.index && st.index !== prev.index) sendWindow();
      });
      // Con el canal ya en marcha (no compite con el arranque del reproductor nativo).
      fullTimer = window.setTimeout(() => useEpg.getState().ensure(urls), 3000);
    }
    const w = window as unknown as { __titanNativeClosed?: (i: number, pos: number, dur: number, info?: number) => void };
    w.__titanNativeClosed = (i, pos, dur, info) => {
      w.__titanNativeClosed = undefined;
      ew.__titanEpg = undefined;
      closed = true;
      unsub?.();
      window.clearTimeout(fullTimer);
      const st = useApp.getState();
      const last = list[i] ?? item;
      if (last.type === "live") st.recordHistory(last);
      // Terminada (último minuto o 5 %): la próxima vez empieza desde el principio.
      else if (dur > 0 && pos >= dur - Math.max(60000, dur / 20)) st.recordHistory(last, 0, dur / 1000);
      else if (pos > 5000) st.recordHistory(last, pos / 1000, dur > 0 ? dur / 1000 : undefined);
      if ((history.state as { titanPlayer?: boolean } | null)?.titanPlayer) history.back();
      else st.closePlayer();
      // Tocó el nombre de la serie o película: se abre su ficha (temporadas, capítulos, sinopsis).
      if (info) {
        const t = detailTarget(last);
        if (t) window.setTimeout(() => useApp.getState().openDetail(t.item, t.season), 60);
      }
    };
    let ok = false;
    try {
      ok = !!native?.play(JSON.stringify(payload));
    } catch (e) {
      console.error("[Titan] reproductor nativo", e);
    }
    if (!ok) {
      w.__titanNativeClosed = undefined;
      toast.error("No se pudo abrir el reproductor");
      useApp.getState().closePlayer();
    }
    return () => {
      closed = true;
      unsub?.();
      window.clearTimeout(fullTimer);
    };
  }, [item, queue]);
  return <div className="fixed inset-0 z-50 bg-black" />;
}

function PlayerInner({ item, queue, guideOpen, setGuideOpen }: { item: MediaItem; queue: MediaItem[]; guideOpen: boolean; setGuideOpen: (v: boolean) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const tsRef = useRef<mpegts.Player | null>(null);
  const hideTimer = useRef<number>(0);
  const guideIdleClose = useRef(false);
  const panelOpen = useRef(false);
  const lastSave = useRef(0);

  const play = useApp((s) => s.play);
  const closePlayer = useApp((s) => s.closePlayer);
  const recordHistory = useApp((s) => s.recordHistory);
  const toggleFavorite = useApp((s) => s.toggleFavorite);
  const fav = useApp((s) => s.favorites.some((f) => f.key === item.key));
  const autoplayNext = useApp((s) => s.settings.autoplayNext);
  const source = useApp((s) => s.sources.find((x) => x.id === item.sourceId));
  const resumeAt = useApp.getState().history.find((h) => h.item.key === item.key)?.position;

  const chain = useMemo(() => engineChain(item), [item]);
  const [engineIdx, setEngineIdx] = useState(0);
  const [reloadTick, setReloadTick] = useState(0);
  const [startMs, setStartMs] = useState<number | null>(null);
  // Motivo del fallo de cada motor, para explicar el error (p. ej. vídeo H.265/HEVC).
  const failures = useRef<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [controls, setControls] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [shortEpg, setShortEpg] = useState<EpgProgram[]>([]);
  const [menu, setMenu] = useState<"tracks" | "group" | null>(null);
  const [tracks, setTracks] = useState<TrackState>({ audio: [], audioSel: -1, subs: [], subSel: -1 });
  const refreshTracks = useCallback(() => setTracks(readTracks(hlsRef.current, videoRef.current)), []);
  const openTracks = useCallback(() => {
    refreshTracks();
    setMenu("tracks");
  }, [refreshTracks]);
  const guideSearch = useRef<HTMLInputElement>(null);
  const fit = useApp((s) => s.settings.videoFit);
  const setSettings = useApp((s) => s.setSettings);
  const [fitToast, setFitToast] = useState<string | null>(null);
  const fitTimer = useRef(0);
  // Tamaño real de la pantalla/ventana y del vídeo, para el ajuste automático.
  const [box, setBox] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [vsize, setVsize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const cycleFit = () => {
    const n = nextFit(fit);
    setSettings({ videoFit: n });
    setFitToast(fitLabel(n));
    window.clearTimeout(fitTimer.current);
    fitTimer.current = window.setTimeout(() => setFitToast(null), 1800);
  };
  panelOpen.current = guideOpen || menu !== null;
  // La barra de progreso (y el tiempo) sólo se dibujan con los controles visibles.
  // Evita re-renderizar el reproductor 4 veces por segundo con la barra oculta: clave
  // para que el directo no dé tirones en Fire TV / Android.
  const uiActive = useRef(true);
  uiActive.current = controls || guideOpen || menu !== null;


  const isLive = item.type === "live";
  const idx = queue.findIndex((q) => q.key === item.key);
  const prevItem = idx > 0 ? queue[idx - 1] : null;
  const nextItem = idx >= 0 && idx < queue.length - 1 ? queue[idx + 1] : null;

  // EPG
  const epgIndex = useEpg((s) => s.index);
  const epgList = useMemo(() => {
    if (!isLive) return undefined;
    const fromIdx = item.epgId ? epgIndex?.get(item.epgId.toLowerCase()) : undefined;
    return fromIdx?.length ? fromIdx : shortEpg;
  }, [epgIndex, item, isLive, shortEpg]);
  const { now, next } = nowNext(epgList);

  // Al abrir la guía de canales: la guía completa se carga ya (en un Worker, sin tirones en el vídeo)
  // y se calienta la conexión con el servidor para que cambiar de canal arranque antes.
  useEffect(() => {
    if (!guideOpen || !isLive) return;
    prewarm(item.url);
    // La lista de canales sale al instante; la guía (secundaria) empieza un momento después, ya con
    // la lista pintada, para que nunca retrase ni entrecorte la apertura.
    const t = window.setTimeout(() => {
      const cat = useApp.getState().catalog;
      useEpg.getState().ensure([cat?.epgUrl, ...(cat?.epgUrls ?? [])]);
    }, 1200);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guideOpen, isLive]);

  // Canales vecinos (↑/↓, CH+/CH−): la conexión con su servidor ya está abierta cuando se pulsa.
  useEffect(() => {
    if (!isLive) return;
    prewarm(prevItem?.url);
    prewarm(nextItem?.url);
  }, [isLive, prevItem?.url, nextItem?.url]);

  // Precarga adaptativa del siguiente canal (sólo escritorio): mínima, medida y cancelable. Ver lib/preload.ts.
  useEffect(() => {
    if (!isLive || startMs == null || isAndroid() || !isTauri()) return;
    const engine = chain[engineIdx];
    const kind = engine === "hls" ? "hls" : engine === "mpegts" || engine === "ts-alt" ? "mpegts" : null;
    if (!kind) return;
    let pre: NextChannelPreloader | null = null;
    let mon: PlayMonitor | null = null;
    // Se espera un instante: el motor del canal (hls/mpegts) se crea en otro efecto de este mismo ciclo.
    const t = window.setTimeout(() => {
      const v = videoRef.current;
      if (!v) return;
      mon = new PlayMonitor(v, kind, kind === "hls" ? hlsRef.current : null, kind === "mpegts" ? (tsRef.current as unknown as { statisticsInfo?: { speed?: number } } | null) : null);
      mon.attach();
      pre = new NextChannelPreloader(mon, () => {
        const c = currentHint() ?? (zapDirection() < 0 ? prevItem : nextItem) ?? nextItem ?? prevItem;
        if (!c || c.key === item.key || c.type !== "live") return null;
        return { item: c, engine: engineChain(c)[0] };
      });
      pre.start();
    }, 1500);
    return () => {
      window.clearTimeout(t);
      pre?.stop();
      mon?.detach();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLive, startMs, engineIdx, reloadTick, prevItem?.key, nextItem?.key]);

  useEffect(() => {
    if (isLive && source?.kind === "xtream" && item.rawId) {
      xtreamShortEpg(source as XtreamSource, item.rawId).then(setShortEpg).catch(() => {});
    }
  }, [isLive, item.rawId, source]);

  const destroy = useCallback(() => {
    hlsRef.current?.destroy();
    hlsRef.current = null;
    if (tsRef.current) {
      try {
        tsRef.current.pause();
        tsRef.current.unload();
        tsRef.current.detachMediaElement();
        tsRef.current.destroy();
      } catch {
        /* ignorar */
      }
      tsRef.current = null;
    }
    const v = videoRef.current;
    if (v) {
      v.removeAttribute("src");
      v.load();
    }
  }, []);

  const tryNext = useCallback(
    (why: string) => {
      if (failures.current.some((f) => f.startsWith(`${chain[engineIdx]}:`))) return; // ya contado
      console.warn("[Titan] motor falló:", chain[engineIdx], why);
      failures.current.push(`${chain[engineIdx]}: ${why}`);
      if (engineIdx < chain.length - 1) setEngineIdx((i) => i + 1);
      else {
        setLoading(false);
        setError(why);
      }
    },
    [chain, engineIdx],
  );

  // Carga del flujo con el motor actual
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !item.url) {
      setError("Este contenido no tiene URL de reproducción");
      return;
    }
    setLoading(true);
    setError(null);
    // No precargar contenido completo: reduce red y memoria, sobre todo en Fire TV.
    v.preload = isLive ? "none" : "metadata";
    destroy();
    const engine = chain[engineIdx];
    const isLast = engineIdx >= chain.length - 1;
    const opts = { ua: item.ua, ref: item.referer };
    const startAt = !isLive && resumeAt && resumeAt > 5 ? resumeAt : 0;
    const t0 = performance.now();
    let started = false;
    let disposed = false;
    const timers: number[] = [];
    const later = (ms: number, f: () => void) => timers.push(window.setTimeout(() => !disposed && f(), ms));

    // Seguir donde se dejó: se salta a esa posición en cuanto el video lo permite. Si la
    // duración aún no se conoce (algunos .ts/.mkv), se vuelve a intentar al conocerse.
    let resumed = !startAt;
    const applyResume = () => {
      if (resumed || disposed) return;
      const d = v.duration;
      if (isFinite(d) && d > 0 && startAt >= d - 60) { resumed = true; return; }
      try {
        v.currentTime = startAt;
        if (Math.abs(v.currentTime - startAt) < 5) resumed = true;
      } catch { /* aún no se puede saltar */ }
    };
    const onReady = () => {
      applyResume();
      if (!resumed) {
        const retry = () => { applyResume(); if (resumed) ["durationchange", "canplay", "playing"].forEach((ev) => v.removeEventListener(ev, retry)); };
        ["durationchange", "canplay", "playing"].forEach((ev) => v.addEventListener(ev, retry));
        later(8000, () => ["durationchange", "canplay", "playing"].forEach((ev) => v.removeEventListener(ev, retry)));
      }
      v.play().catch(() => setPaused(true));
    };
    const onPlaying = () => {
      if (started) return;
      started = true;
      const took = Math.round(performance.now() - t0);
      setStartMs(took);
      rememberEngine(item, engine);
      recordStartMs(item, engine, took);
    };
    v.addEventListener("playing", onPlaying);

    // Si el motor no arranca a tiempo, se pasa al siguiente en vez de esperar al error
    // (que puede tardar 20–60 s). El último motor tiene todo el tiempo que necesite.
    if (!isLast) {
      const limit = engine === "ts-alt" ? engineTimeoutMs(item, engine, 3500, 8000) : isLive ? engineTimeoutMs(item, engine, 7000, 12000) : 15000;
      later(limit, () => !started && tryNext("tardó demasiado en arrancar"));
    }
    // El último motor tampoco espera para siempre: sin imagen en 25 s (directo) o 45 s (VOD) se avisa.
    else later(isLive ? 25000 : 45000, () => !started && tryNext("tardó demasiado en arrancar"));

    if (engine === "hls") {
      if (Hls.isSupported()) {
        // Directo: empieza en la calidad más baja (como el reproductor nativo de Android) para que salga
        // la imagen antes; el ABR sube solo a la mejor que aguante la conexión. VOD conserva el auto.
        const hls = new Hls(isLive ? { ...HLS_CONFIG, startLevel: 0, loader: CachedLoader } : HLS_CONFIG);
        hlsRef.current = hls;
        let mediaRecoveries = 0;
        hls.on(Hls.Events.MANIFEST_PARSED, onReady);
        if (!isLive) {
          // 2.0.23: idioma de audio / subtítulos elegido la última vez.
          const remember = () => applyRemembered(hls, v);
          hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, remember);
          hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, remember);
        }
        hls.on(Hls.Events.ERROR, (_e, data) => {
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveries < 2) {
            mediaRecoveries++;
            hls.recoverMediaError();
            return;
          }
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR && started) {
            hls.startLoad(); // corte de red con el canal ya en marcha: reintentar sin cambiar de motor
            return;
          }
          tryNext(`HLS: ${data.details}`);
        });
        hls.loadSource(proxify(item.url, opts));
        hls.attachMedia(v);
      } else if (v.canPlayType("application/vnd.apple.mpegurl")) {
        v.src = proxify(item.url, opts);
        v.addEventListener("loadedmetadata", onReady, { once: true });
      } else tryNext("HLS no soportado");
    } else if (engine === "mpegts" || engine === "ts-alt") {
      if (mpegts.getFeatureList().mseLivePlayback) {
        const url = engine === "ts-alt" ? tsAltUrl(item.url) : item.url;
        const p = mpegts.createPlayer(
          { type: "mpegts", isLive, url: proxify(url, opts) },
          {
            enableWorker: true,
            lazyLoad: false,
            // Arranque inmediato: sin "stash" previo de 384 KB antes de entregar datos.
            enableStashBuffer: !isLive,
            stashInitialSize: 128 * 1024,
            autoCleanupSourceBuffer: true,
            autoCleanupMaxBackwardDuration: 30,
            autoCleanupMinBackwardDuration: 10,
            // Directo: persigue la latencia acelerando suavemente (nunca salta) para que no
            // se acumule retraso y el canal no se quede congelado esperando al búfer.
            liveBufferLatencyChasing: isLive,
            liveBufferLatencyMaxLatency: 6,
            liveBufferLatencyMinRemain: 0.5,
            liveSync: isLive,
            liveSyncMaxLatency: 5,
            liveSyncTargetLatency: 2.5,
            liveSyncPlaybackRate: 1.15,
            // VOD en .ts: pedir rangos permite saltar y reanudar sin recargar todo el archivo.
            ...(isLive ? {} : { seekType: "range" as const }),
          },
        );
        tsRef.current = p;
        p.on(mpegts.Events.ERROR, (type: string, detail: string) => {
          if (started && type === mpegts.ErrorTypes.NETWORK_ERROR) {
            // Corte momentáneo con el canal ya en marcha: reconectar el mismo motor.
            later(500, () => setReloadTick((t) => t + 1));
            return;
          }
          tryNext(`MPEG-TS: ${type} ${detail}`);
        });
        p.attachMediaElement(v);
        p.load();
        v.addEventListener("loadedmetadata", onReady, { once: true });
        Promise.resolve(p.play()).catch(() => {});
      } else tryNext("MPEG-TS no soportado");
    } else {
      v.src = engine === "native" ? item.url : proxify(item.url, opts);
      v.addEventListener("loadedmetadata", onReady, { once: true });
    }

    // Anticongelamiento: si la imagen se queda parada, se recupera sola.
    let stallTimer = 0;
    let stalls = 0;
    const clearStall = () => window.clearTimeout(stallTimer);
    const onWaiting = () => {
      if (!started) return;
      clearStall();
      stallTimer = window.setTimeout(() => {
        if (disposed || !v.paused && v.readyState >= 3) return;
        stalls++;
        const b = v.buffered;
        const end = b.length ? b.end(b.length - 1) : 0;
        if (end - v.currentTime > 1) {
          v.currentTime = Math.min(end - 0.5, v.currentTime + 1); // saltar un hueco del búfer
        } else if (hlsRef.current) {
          const live = hlsRef.current.liveSyncPosition;
          if (isLive && live) v.currentTime = live;
          hlsRef.current.startLoad();
        } else if (stalls <= 3) {
          setReloadTick((t) => t + 1); // reconectar el flujo (mpegts / nativo)
        }
        v.play().catch(() => {});
      }, isLive ? 4000 : 6000);
    };
    v.addEventListener("waiting", onWaiting);
    v.addEventListener("playing", clearStall);

    return () => {
      disposed = true;
      timers.forEach((t) => window.clearTimeout(t));
      clearStall();
      v.removeEventListener("playing", onPlaying);
      v.removeEventListener("waiting", onWaiting);
      v.removeEventListener("playing", clearStall);
      destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineIdx, item.url, reloadTick]);

  // Eventos del <video>
  useEffect(() => {
    const v = videoRef.current!;
    const on = (ev: string, fn: () => void) => v.addEventListener(ev, fn);
    const handlers: Array<[string, () => void]> = [
      ["playing", () => (setLoading(false), setPaused(false))],
      ["pause", () => setPaused(true)],
      ["waiting", () => setLoading(true)],
      ["canplay", () => setLoading(false)],
      ["timeupdate", () => {
        // Sólo se actualiza la interfaz cuando la barra está visible (evita re-renders
        // constantes durante la reproducción); el guardado de "Continuar viendo" sigue igual.
        if (!isLive) {
          if (uiActive.current) setTime(v.currentTime);
          if (Date.now() - lastSave.current > 10000) {
            lastSave.current = Date.now();
            recordHistory(item, v.currentTime, v.duration);
          }
        }
      }],
      ["durationchange", () => setDuration(isFinite(v.duration) ? v.duration : 0)],
      ["resize", () => setVsize({ w: v.videoWidth, h: v.videoHeight })],
      ["loadedmetadata", () => {
        setVsize({ w: v.videoWidth, h: v.videoHeight });
        if (!isLive && !hlsRef.current) applyRemembered(null, v);
      }],
      ["volumechange", () => setMuted(v.muted)],
      ["error", () => {
        const c = v.error?.code;
        if (chain[engineIdx]?.startsWith("native")) tryNext(c === 4 ? "Formato o códec no soportado por este dispositivo" : `Error de vídeo (${c})`);
      }],
      ["ended", () => {
        if (!isLive) recordHistory(item, 0, v.duration);
        if (autoplayNext && nextItem && !isLive) play(nextItem, queue);
      }],
    ];
    handlers.forEach(([e, f]) => on(e, f));
    return () => handlers.forEach(([e, f]) => v.removeEventListener(e, f));
  }, [autoplayNext, chain, engineIdx, isLive, item, nextItem, play, queue, recordHistory, tryNext]);

  const close = useCallback(() => {
    const v = videoRef.current;
    if (v && !isLive && v.currentTime > 5) {
      const d = isFinite(v.duration) ? v.duration : 0;
      recordHistory(item, d > 0 && v.currentTime >= d - Math.max(60, d / 20) ? 0 : v.currentTime, v.duration);
    }
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (history.state?.titanPlayer) history.back();
    else closePlayer();
  }, [closePlayer, isLive, item, recordHistory]);

  // Tocar el nombre: cierra el reproductor y abre la ficha con temporadas, capítulos y sinopsis.
  const openInfo = useCallback(() => {
    const t = detailTarget(item);
    close();
    if (t) window.setTimeout(() => useApp.getState().openDetail(t.item, t.season), 60);
  }, [close, item]);

  const poke = useCallback(() => {
    setControls(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (!panelOpen.current) setControls(false);
    }, 5000);
  }, []);

  useEffect(() => {
    poke();
    return () => window.clearTimeout(hideTimer.current);
  }, [poke]);

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // Mando: cuando la barra aparece (o se cierra la guía) el foco va al botón Reproducir/Pausa,
  // nunca a "Volver" ni a un botón invisible.
  const playBtnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!controls || guideOpen || menu) return;
    const a = document.activeElement;
    if (!a || a === document.body || a === rootRef.current || !rootRef.current?.contains(a)) focusEl(playBtnRef.current);
  }, [controls, guideOpen, menu]);

  useEffect(() => {
    if (!guideOpen) return;
    let timer = window.setTimeout(() => {
      guideIdleClose.current = true;
      setGuideOpen(false);
      setControls(false);
    }, 5000);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        guideIdleClose.current = true;
        setGuideOpen(false);
        setControls(false);
      }, 5000);
    };
    window.addEventListener("keydown", reset, true);
    window.addEventListener("pointerdown", reset, { passive: true });
    window.addEventListener("pointermove", reset, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", reset, true);
      window.removeEventListener("pointerdown", reset);
      window.removeEventListener("pointermove", reset);
    };
  }, [guideOpen, setGuideOpen]);

  const togglePlay = () => {
    const v = videoRef.current!;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };
  const seek = (d: number) => {
    const v = videoRef.current!;
    if (!isLive) v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + d));
  };
  const zap = (target: MediaItem | null) => {
    if (!target) return;
    noteZap(target === prevItem ? -1 : 1);
    // 2.0.27: al cambiar de capítulo se guarda dónde iba el actual.
    const v = videoRef.current;
    if (v && !isLive && v.currentTime > 5) {
      const d = isFinite(v.duration) ? v.duration : 0;
      recordHistory(item, d > 0 && v.currentTime >= d - Math.max(60, d / 20) ? 0 : v.currentTime, v.duration);
    }
    play(target, queue);
  };
  const toggleFs = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else rootRef.current?.requestFullscreen?.().catch(() => {});
  };
  const openHelp = async (kind: "hevc" | "vlc") => {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_help", { kind });
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const openVlc = async () => {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_in_vlc", { url: item.url });
      videoRef.current?.pause();
    } catch (e) {
      toast.error(errMsg(e), { action: { label: "Descargar VLC", onClick: () => openHelp("vlc") } });
    }
  };
  // ¿Fallaron los motores por el formato de vídeo (normalmente H.265/HEVC) y no por la red?
  const codecProblem =
    !!error &&
    (failures.current.some((f) => /codec|MSEError|bufferAppend/i.test(f)) ||
      (failures.current.length > 0 && failures.current.every((f) => /no soportado/i.test(f))));
  const desktop = isTauri() && !isAndroid();

  // Teclado / mando (atajos de Magis Windows y Roku):
  //  Esc/Atrás: cierra guía/menú → oculta barra → sale · Espacio: pausa · G: guía · F/F11: pantalla completa
  //  RePág/AvPág o ↑/↓ (barra oculta): canal ±   ·   ←/→ (barra oculta): −15 s / +30 s   ·   ◀◀ ▶▶: ±60 s
  //  OK o ← en TV en vivo con la barra oculta: abre la guía (como en Roku)
  // El manejador se guarda en un ref y el listener de teclado se registra una sola vez.
  // Antes se volvía a registrar en cada render (y durante la reproducción hay varios por
  // segundo), lo que provocaba tirones en mandos/TV.
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandler.current = (e: KeyboardEvent) => {
      const k = e.key;
      const tgt = e.target as HTMLInputElement;
      const isRange = tgt?.tagName === "INPUT" && tgt.type === "range";
      const typing = tgt?.tagName === "INPUT" && !isRange;
      const back = k === "Escape" || k === "GoBack" || k === "BrowserBack" || k === "Back" || (k === "Backspace" && !typing);
      const stop = () => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      if (back) {
        stop();
        if (menu) setMenu(null);
        else if (guideOpen) setGuideOpen(false);
        else if (controls && k !== "Escape") setControls(false);
        else close();
        return;
      }
      if (k === "PageUp" || k === "ChannelUp" || k === "MediaPreviousTrack") return stop(), zap(prevItem), poke();
      if (k === "PageDown" || k === "ChannelDown" || k === "MediaNextTrack") return stop(), zap(nextItem), poke();
      if (k === "MediaPlayPause" || k === "PlayPause" || (k === " " && !typing)) return stop(), togglePlay(), poke();
      if (k === "MediaPlay" || k === "Play") return stop(), videoRef.current?.play().catch(() => {}), poke();
      if (k === "MediaPause" || k === "Pause") return stop(), videoRef.current?.pause(), poke();
      if (k === "MediaRewind") return stop(), isLive ? zap(prevItem) : seek(-60), poke();
      if (k === "MediaFastForward") return stop(), isLive ? zap(nextItem) : seek(60), poke();
      if (k === "AudioVolumeMute" || k === "VolumeMute") return stop(), setMuted((m) => !m), poke();
      if (k === "MediaStop") return stop(), videoRef.current?.pause(), poke();
      if (typing) return;
      // Barra de progreso enfocada: ←/→ saltan 15 s (no 1 s como haría el control nativo).
      if (isRange && (k === "ArrowLeft" || k === "ArrowRight")) return stop(), seek(k === "ArrowLeft" ? -15 : 15), poke();
      if (k === "F11" || k === "f" || k === "F") return stop(), toggleFs();
      if (k === "g" || k === "G" || k === "Guide" || k === "Menu" || k === "ContextMenu") return stop(), setGuideOpen(!guideOpen);
      if (k === "a" || k === "A") return stop(), cycleFit(), poke();
      if (!isLive && !guideOpen && !menu && (k === "s" || k === "S" || k === "Subtitle" || k === "ClosedCaptionToggle" || k === "AudioTrack")) return stop(), openTracks(), poke();

      if (k === "Enter" || k === "Select" || k === "NumpadEnter" || k === "Center") {
        const focused = document.activeElement;
        if ((guideOpen || menu || controls) && focused instanceof HTMLElement && rootRef.current?.contains(focused) && focused.matches("button:not([disabled]),a[href],[role=button]")) {
          stop();
          focused.click();
          return;
        }
      }

      if (guideOpen || menu) {
        // En la guía, escribir empieza a buscar (como PlayerGuideWindow).
        if (guideOpen && k.length === 1 && /\S/.test(k) && !e.ctrlKey && !e.metaKey) guideSearch.current?.focus();
        return; // flechas: navegación normal dentro del panel
      }
      if (!controls) {
        stop();
        if (k === "ArrowUp") isLive && zap(prevItem);
        else if (k === "ArrowDown") isLive ? zap(nextItem) : openTracks();
        else if (k === "ArrowLeft") isLive ? setGuideOpen(true) : seek(-15);
        else if (k === "ArrowRight") !isLive && seek(30);
        else if (k === "Enter" || k === "Select" || k === "NumpadEnter" || k === "Center") isLive ? setGuideOpen(true) : togglePlay();
        poke();
      } else poke();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // Mientras la guía o un menú estén abiertos la barra no se oculta.
  useEffect(() => {
    if (guideOpen || menu) {
      setControls(true);
      window.clearTimeout(hideTimer.current);
    } else if (guideIdleClose.current) guideIdleClose.current = false;
    else poke();
  }, [guideOpen, menu, poke]);

  const progress = duration ? (time / duration) * 100 : 0;
  const liveProgress = now ? ((Date.now() - now.start) / (now.end - now.start)) * 100 : 0;

  return (
    <div
      ref={rootRef}
      data-nav-layer
      tabIndex={-1}
      className={cn("player-root fixed inset-0 z-50 bg-black text-white outline-none select-none", !controls && "cursor-none")}
      onMouseMove={poke}
      onTouchStart={poke}
    >
      <video ref={videoRef} style={videoStyle(fit, box.w, box.h, vsize.w, vsize.h)} playsInline onClick={() => (controls ? togglePlay() : poke())} />

      {fitToast && (
        <div className="pointer-events-none absolute left-1/2 top-1/3 z-10 -translate-x-1/2 rounded-full bg-black/75 px-5 py-2 text-sm font-semibold">
          Pantalla: {fitToast}
        </div>
      )}

      {loading && !error && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <Loader2 className="size-14 animate-spin text-[#a8c7fa]" />
        </div>
      )}

      {error && (
        <div className="absolute inset-0 grid place-items-center bg-black/80 p-6">
          <div className="max-w-lg space-y-4 text-center">
            {codecProblem ? (
              <>
                <p className="text-lg font-semibold">Este canal usa vídeo H.265 (HEVC)</p>
                <p className="text-sm text-white/70">
                  {desktop
                    ? "Windows necesita la extensión gratuita «Extensiones de vídeo HEVC» para reproducirlo dentro de Titan TV. Instálala una vez desde Microsoft Store, reinicia Titan TV y el canal abrirá. También puedes abrirlo en VLC."
                    : "Este equipo no puede decodificar ese formato dentro de la app. Prueba otro canal de la misma categoría (suele haber versión HD/SD en H.264)."}
                </p>
              </>
            ) : (
              <>
                <p className="text-lg font-semibold">No se pudo reproducir</p>
                <p className="text-sm text-white/70">{/HTTP|403|404|401|NetworkError|tardó/i.test(failures.current.join(" ")) ? "El servidor no respondió o rechazó el canal (puede estar caído o sin cupo de conexiones)." : error}</p>
              </>
            )}
            <div className="flex flex-wrap justify-center gap-2">
              {codecProblem && desktop && (
                <button className="h-11 rounded-full bg-[#a8c7fa] px-6 font-medium text-[#003258]" onClick={() => openHelp("hevc")}>
                  Instalar soporte HEVC (gratis)
                </button>
              )}
              <button
                className={cn("h-11 rounded-full px-6 font-medium", codecProblem && desktop ? "bg-white/10" : "bg-[#a8c7fa] text-[#003258]")}
                onClick={() => {
                  failures.current = [];
                  setEngineIdx(0);
                  setReloadTick((t) => t + 1);
                }}
              >
                Reintentar
              </button>
              {desktop && (
                <button className="h-11 rounded-full bg-white/10 px-6 font-medium" onClick={openVlc}>
                  Abrir en VLC
                </button>
              )}
              <button className="h-11 rounded-full bg-white/10 px-6 font-medium" onClick={close}>
                Volver
              </button>
            </div>
            {failures.current.length > 0 && <p className="text-[11px] text-white/35">Detalles: {failures.current.join(" · ")}</p>}
          </div>
        </div>
      )}

      {/* Capa de controles */}
      <div className={cn("absolute inset-0 flex flex-col justify-between transition-opacity duration-300", controls ? "opacity-100" : "pointer-events-none opacity-0")}>
        <div className="flex items-center gap-3 bg-gradient-to-b from-black/80 to-transparent p-4 pt-[max(var(--safe-top),16px)]">
          <CtrlBtn label="Volver" onClick={close}>
            <ArrowLeft />
          </CtrlBtn>
          {item.poster && isLive && <img src={item.poster} alt="" className="h-9 w-9 rounded-lg bg-white/10 object-contain p-0.5" />}
          <div className="min-w-0 flex-1">
            {isLive ? (
              <p className="truncate text-lg font-semibold">{item.title}</p>
            ) : (
              <button
                onClick={openInfo}
                title="Ver sinopsis e información"
                className="block max-w-full truncate text-left text-lg font-semibold underline-offset-4 hover:underline focus-visible:underline"
              >
                {item.seriesTitle && item.type === "episode" ? `${item.seriesTitle} · ` : ""}{item.title}
              </button>
            )}
            {item.type === "episode" && item.season != null && (
              <p className="text-xs text-white/60">Temporada {item.season} · Episodio {item.episode}</p>
            )}
            {startMs != null && (
              <p className="text-[11px] text-white/50" title="Tiempo desde que se pidió el canal hasta ver la imagen">
                ⚡ Arrancó en {(startMs / 1000).toFixed(1)} s
              </p>
            )}
          </div>
          <CtrlBtn label={fav ? "Quitar de favoritos" : "Añadir a favoritos"} onClick={() => toggleFavorite(item)}>
            <Star className={cn(fav && "fill-[#fdd663] text-[#fdd663]")} />
          </CtrlBtn>
          {isTauri() && !isAndroid() && (
            <CtrlBtn label="Abrir en VLC" onClick={openVlc}>
              <ExternalLink />
            </CtrlBtn>
          )}
        </div>

        <div className="space-y-3 bg-gradient-to-t from-black/90 via-black/60 to-transparent p-4 pb-[max(var(--safe-bottom),16px)]">
          {isLive && (now || next) && (
            <div className="max-w-2xl space-y-1.5">
              {now && (
                <>
                  <p className="text-sm">
                    <span className="mr-2 rounded bg-[#d93025] px-1.5 py-0.5 text-[10px] font-bold">EN VIVO</span>
                    <span className="font-semibold">{now.title}</span>
                    <span className="ml-2 text-white/60">{fmtTime(now.start)} – {fmtTime(now.end)}</span>
                  </p>
                  <div className="h-1 w-full max-w-md overflow-hidden rounded-full bg-white/20">
                    <div className="h-full rounded-full bg-[#a8c7fa]" style={{ width: `${liveProgress}%` }} />
                  </div>
                </>
              )}
              {next && <p className="text-xs text-white/60">A continuación: {fmtTime(next.start)} {next.title}</p>}
            </div>
          )}

          {!isLive && (
            <div className="flex items-center gap-3 text-xs tabular-nums">
              <span>{fmtDuration(time)}</span>
              <SeekBar time={time} duration={duration} progress={progress} onSeek={(t) => (videoRef.current!.currentTime = t)} />
              <span>{fmtDuration(duration)}</span>
            </div>
          )}

          <div className="flex items-center justify-center gap-2 sm:gap-4">
            {isLive ? (
              <CtrlBtn label="Canal anterior" onClick={() => zap(prevItem)} disabled={!prevItem}>
                <ChevronUp />
              </CtrlBtn>
            ) : (
              <CtrlBtn label="Retroceder 15 s" onClick={() => seek(-15)}>
                <RotateCcw />
              </CtrlBtn>
            )}
            <button
              ref={playBtnRef}
              aria-label={paused ? "Reproducir" : "Pausa"}
              onClick={togglePlay}
              className="grid size-16 place-items-center rounded-full bg-[#a8c7fa] text-[#003258] transition-transform active:scale-95"
            >
              {paused ? <Play className="size-7 fill-current" /> : <Pause className="size-7 fill-current" />}
            </button>
            {isLive ? (
              <CtrlBtn label="Canal siguiente" onClick={() => zap(nextItem)} disabled={!nextItem}>
                <ChevronDown />
              </CtrlBtn>
            ) : (
              <CtrlBtn label="Avanzar 15 s" onClick={() => seek(15)}>
                <RotateCw />
              </CtrlBtn>
            )}
            {!isLive && item.type === "episode" && (
              <>
                <CtrlBtn label="Capítulo anterior" onClick={() => zap(prevItem)} disabled={!prevItem}>
                  <SkipBack />
                </CtrlBtn>
                <CtrlBtn label="Capítulo siguiente" onClick={() => zap(nextItem)} disabled={!nextItem}>
                  <SkipForward />
                </CtrlBtn>
              </>
            )}
            {!isLive && item.type !== "episode" && nextItem && (
              <CtrlBtn label="Siguiente" onClick={() => zap(nextItem)}>
                <SkipForward />
              </CtrlBtn>
            )}
            <div className="mx-1 h-8 w-px bg-white/20" />
            <CtrlBtn label={muted ? "Activar sonido" : "Silenciar"} onClick={() => (videoRef.current!.muted = !muted)}>
              {muted ? <VolumeX /> : <Volume2 />}
            </CtrlBtn>
            {isLive && (
              <CtrlBtn label="Guía (G)" onClick={() => setGuideOpen(!guideOpen)}>
                <ListVideo />
              </CtrlBtn>
            )}
            {!isLive && (
              <CtrlBtn label="Audio y subtítulos (S)" onClick={openTracks}>
                <Captions />
              </CtrlBtn>
            )}
            <CtrlBtn label={`Ajustar pantalla: ${fitLabel(fit)} (A)`} onClick={cycleFit}>
              <Proportions />
            </CtrlBtn>
            <CtrlBtn label="Pantalla completa" onClick={toggleFs}>
              {fullscreen ? <Minimize /> : <Maximize />}
            </CtrlBtn>
          </div>
          {isLive && (
            <p className="hidden text-center text-[11px] text-white/40 md:block">
              ↑/↓ cambia de canal · G guía · A ajustar pantalla · Esc sale
            </p>
          )}
        </div>
      </div>
      {menu === "tracks" && !isLive && (
        <TrackMenu
          {...tracks}
          onAudio={(id) => {
            setAudio(hlsRef.current, videoRef.current, id);
            setMenu(null);
            setTimeout(refreshTracks, 300);
          }}
          onSub={(id) => {
            setSub(hlsRef.current, videoRef.current, id);
            setMenu(null);
            setTimeout(refreshTracks, 300);
          }}
          onClose={() => setMenu(null)}
        />
      )}
      {guideOpen && (
        <PlayerGuide
          ref={guideSearch}
          current={item}
          queue={queue.length ? queue : [item]}
          onPick={(i, q) => {
            setGuideOpen(false);
            if (i.key !== item.key) play(i, q);
          }}
          onClose={() => setGuideOpen(false)}
        />
      )}
    </div>
  );
}

function CtrlBtn({ label, children, onClick, disabled }: { label: string; children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="grid size-12 place-items-center rounded-full text-white transition-colors hover:bg-white/15 focus-visible:bg-white/20 disabled:opacity-30 [&_svg]:size-6"
    >
      {children}
    </button>
  );
}

/**
 * Barra de progreso de películas y series. Al pasar el cursor (o el dedo) por encima sale un
 * globo con el minuto exacto de ese punto, para saber a dónde se va a saltar antes de soltar.
 * Con el mando/teclado (barra enfocada) el globo muestra la posición actual mientras se mueve.
 */
function SeekBar({ time, duration, progress, onSeek }: { time: number; duration: number; progress: number; onSeek: (t: number) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const at = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || !duration || r.width <= 0) return null;
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width));
  };
  const frac = hover != null ? hover : focused && duration ? time / duration : null;
  return (
    <div className="relative flex flex-1 items-center">
      {frac != null && duration > 0 && (
        <div
          className="pointer-events-none absolute bottom-full mb-3 -translate-x-1/2 rounded-lg bg-black/85 px-2.5 py-1 text-sm font-semibold text-white shadow-lg ring-1 ring-white/20"
          style={{ left: `${frac * 100}%` }}
        >
          {fmtDuration(frac * duration)}
        </div>
      )}
      <input
        ref={ref}
        type="range"
        min={0}
        max={duration || 0}
        step={1}
        value={time}
        onChange={(e) => onSeek(Number(e.target.value))}
        onPointerMove={(e) => setHover(at(e.clientX))}
        onPointerDown={(e) => setHover(at(e.clientX))}
        onPointerLeave={() => setHover(null)}
        onPointerUp={(e) => { if (e.pointerType !== "mouse") setHover(null); }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        className="h-1 w-full cursor-pointer accent-[#a8c7fa]"
        style={{ background: `linear-gradient(to right, #a8c7fa ${progress}%, rgba(255,255,255,.25) ${progress}%)` }}
        aria-label="Posición"
      />
    </div>
  );
}
