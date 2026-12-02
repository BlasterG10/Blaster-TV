// Precarga ADAPTATIVA del siguiente canal (sólo escritorio / navegador con el proxy local).
//
// Principio: gastar el mínimo de red posible y apartarse en cuanto el canal que se está viendo
// empeora. Sólo se precarga UN canal (el vecino en la dirección en que se viene cambiando, o el
// canal enfocado en la guía) y sólo lo imprescindible para arrancar rápido:
//   · HLS: lista maestra + lista de la calidad más baja + el primer fragmento (rango de bytes acotado).
//     Lo que llega COMPLETO se guarda 15 s y hls.js lo usa en vez de volver a pedirlo.
//   · MPEG-TS (Xtream .ts): petición de rango acotada (64–384 KB) que despierta el servidor y mide la red;
//     mpegts.js no admite datos precargados, así que no se reutilizan los bytes.
//
// ── Umbrales (TH) ─────────────────────────────────────────────────────────────────────────────
//  Bitrate del canal actual B: hls → bitrate de la calidad en uso; mpegts → velocidad medida × 8; si no se
//  conoce, 4 Mbps.  Capacidad C: la MENOR de las estimaciones disponibles (hls.bandwidthEstimate, última
//  medición de la propia precarga si tiene < 2 min, navigator.connection.downlink).
//    · saveData activado, o red 2G/3G           → NINGUNA precarga
//    · C desconocida                            → "probe": sólo lista maestra / 64 KB (mide la red)
//    · C <  1,5 × B + 1 Mbps                    → NINGUNA (red justa)
//    · 1,5 × B + 1 Mbps ≤ C < 2 × B + 2 Mbps    → "minimal": primer fragmento ≤ 256 KB (TS: 128 KB)
//    · C ≥ 2 × B + 2 Mbps                       → "full": primer fragmento ≤ 1 MB (TS: 384 KB)
//  Sólo empieza si el canal actual lleva ≥ 6 s reproduciendo y tiene colchón sano (hls ≥ 6 s, ts ≥ 1 s).
//  Presupuesto: 12 MB por canal visto; una ronda cada 20 s; se apaga solo a los 3 min.
//
// ── Vigilancia en tiempo real (cada 0,5 s durante la ronda y cada 2 s entre rondas) ──────────────
//  Se CANCELA al instante (se aborta la petición) si, desde que empezó la ronda: el vídeo se para o espera
//  (waiting/stalled); el colchón baja de 3 s (hls) / 0,4 s (ts); hls baja de calidad; el tiempo de carga de
//  un fragmento supera el 60 % de su duración (o sube > 1,8× su media); se pierden > 8 fotogramas; la
//  velocidad mpegts cae por debajo del 60 % de la que había; o la red pasa a saveData/2G/3G.
//  Tras cancelar hay ENFRIAMIENTO de 30 s, 60 s y 120 s (cancelaciones seguidas); no se reintenta antes.
//  Si el servidor rechaza la precarga (401/403/429/458/509) o la cuenta Xtream sólo admite 1 conexión, se
//  desactiva la precarga de esa fuente durante 30 min.
import type Hls from "hls.js";
import { initNet, proxify } from "./net";
import { xtreamLogin } from "./xtream";
import { useApp } from "@/stores/app";
import type { MediaItem, XtreamSource } from "./types";

export const TH = {
  SETTLE_MS: 6000,
  START_BUFFER_HLS: 6,
  START_BUFFER_TS: 1,
  CANCEL_BUFFER_HLS: 3,
  CANCEL_BUFFER_TS: 0.4,
  FACTOR_FULL: 2,
  HEADROOM_FULL: 2_000_000,
  FACTOR_MIN: 1.5,
  HEADROOM_MIN: 1_000_000,
  DEFAULT_BITRATE: 4_000_000,
  HLS_CAP: { probe: 0, minimal: 256 * 1024, full: 1024 * 1024 },
  TS_CAP: { probe: 64 * 1024, minimal: 128 * 1024, full: 384 * 1024 },
  ROUND_EVERY_MS: 20_000,
  MAX_ACTIVE_MS: 3 * 60_000,
  BUDGET_BYTES: 12 * 1024 * 1024,
  COOLDOWNS_MS: [30_000, 60_000, 120_000],
  FRAG_RATIO_MAX: 0.6,
  FRAG_RATIO_RISE: 1.8,
  DROPPED_MAX: 8,
  SPEED_DROP: 0.6,
  CACHE_TTL_MS: 15_000,
  SOURCE_BAN_MS: 30 * 60_000,
} as const;

export type Tier = "none" | "probe" | "minimal" | "full";
export type Kind = "hls" | "mpegts";

interface NetInfo {
  saveData?: boolean;
  effectiveType?: string;
  downlink?: number;
  addEventListener?: (t: string, f: () => void) => void;
  removeEventListener?: (t: string, f: () => void) => void;
}
const conn = (): NetInfo | undefined => (navigator as Navigator & { connection?: NetInfo }).connection;

/** Función pura (probada aparte): nivel de precarga permitido según bitrate actual y capacidad. */
export function decideTier(i: { bitrate: number; capacity: number | null; saveData?: boolean; effectiveType?: string }): { tier: Tier; reason: string } {
  if (i.saveData) return { tier: "none", reason: "ahorro de datos" };
  if (i.effectiveType && /^(slow-2g|2g|3g)$/.test(i.effectiveType)) return { tier: "none", reason: `red ${i.effectiveType}` };
  if (i.capacity == null || !isFinite(i.capacity) || i.capacity <= 0) return { tier: "probe", reason: "capacidad desconocida" };
  if (i.capacity >= i.bitrate * TH.FACTOR_FULL + TH.HEADROOM_FULL) return { tier: "full", reason: "red sobrada" };
  if (i.capacity >= i.bitrate * TH.FACTOR_MIN + TH.HEADROOM_MIN) return { tier: "minimal", reason: "red justa" };
  return { tier: "none", reason: "red lenta" };
}

const rank: Record<Tier, number> = { none: 0, probe: 1, minimal: 2, full: 3 };

// ── Enfriamiento y bloqueo por fuente (a nivel de módulo: sobreviven al cambio de canal) ───────────────
const cool = { until: 0, level: 0, last: 0 };
export function triggerCooldown(): void {
  const now = Date.now();
  cool.level = now - cool.last < 5 * 60_000 ? Math.min(cool.level + 1, TH.COOLDOWNS_MS.length) : 1;
  cool.last = now;
  cool.until = now + TH.COOLDOWNS_MS[cool.level - 1];
}
const inCooldown = () => Date.now() < cool.until;

const banKey = (id: string) => `titan.nopreload.${id}`;
function banned(id: string): boolean {
  try {
    return Number(localStorage.getItem(banKey(id)) || 0) > Date.now();
  } catch {
    return false;
  }
}
function ban(id: string) {
  try {
    localStorage.setItem(banKey(id), String(Date.now() + TH.SOURCE_BAN_MS));
  } catch {
    /* sin almacenamiento */
  }
}

const maxConn = new Map<string, { n: number; at: number }>();
async function allowsTwoConnections(src: XtreamSource): Promise<boolean> {
  const c = maxConn.get(src.id);
  if (c && (c.n >= 2 || Date.now() - c.at < 5 * 60_000)) return c.n >= 2;
  try {
    const info = await xtreamLogin(src);
    const n = Number(info.max_connections) || 1;
    maxConn.set(src.id, { n, at: Date.now() });
    return n >= 2;
  } catch {
    maxConn.set(src.id, { n: 0, at: Date.now() });
    return false;
  }
}

// ── Dirección de cambio y canal enfocado en la guía ────────────────────────────────────────────────────
let lastDir: 1 | -1 = 1;
export const noteZap = (dir: 1 | -1) => void (lastDir = dir);
export const zapDirection = () => lastDir;
let hint: { item: MediaItem; at: number } | null = null;
let hintTimer = 0;
let active: NextChannelPreloader | null = null;
/** El canal enfocado en la guía pasa a ser el objetivo (tras 0,7 s sin moverse). */
export function hintPreload(item: MediaItem): void {
  window.clearTimeout(hintTimer);
  hintTimer = window.setTimeout(() => {
    if (item.type !== "live" || !item.url) return;
    hint = { item, at: Date.now() };
    active?.kick();
  }, 700);
}
export const currentHint = (): MediaItem | null => (hint && Date.now() - hint.at < 30_000 ? hint.item : null);

// ── Caché de lo precargado que hls.js reutiliza ────────────────────────────────────────────────────────
interface Cached {
  data: string | ArrayBuffer;
  at: number;
  loadMs: number;
  ttfb: number;
}
const cache = new Map<string, Cached>();
function cachePut(url: string, data: string | ArrayBuffer, loadMs: number, ttfb: number) {
  const now = Date.now();
  for (const [k, v] of cache) if (now - v.at > TH.CACHE_TTL_MS) cache.delete(k);
  while (cache.size >= 6) cache.delete(cache.keys().next().value as string);
  cache.set(url, { data, at: now, loadMs, ttfb });
}
function takePreloaded(url: string): Cached | null {
  const c = cache.get(url);
  if (!c) return null;
  cache.delete(url);
  return Date.now() - c.at <= TH.CACHE_TTL_MS ? c : null;
}

/** Cargador de hls.js que sirve lo precargado (una sola vez, 15 s de validez) y si no, la red de siempre. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function makeCachedLoader(HlsClass: any): any {
  const Base = HlsClass.DefaultConfig.loader;
  return class CachedLoader extends Base {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    load(context: any, config: any, callbacks: any) {
      const hit = takePreloaded(context.url);
      if (!hit || (context.responseType === "arraybuffer") !== (typeof hit.data !== "string")) {
        super.load(context, config, callbacks);
        return;
      }
      const now = performance.now();
      const stats = this.stats;
      // Tiempos reales de la descarga original para no falsear la estimación de ancho de banda del ABR.
      stats.loading.start = now - hit.loadMs;
      stats.loading.first = stats.loading.start + hit.ttfb;
      stats.loading.end = now;
      stats.loaded = stats.total = typeof hit.data === "string" ? hit.data.length : hit.data.byteLength;
      callbacks.onSuccess({ url: context.url, data: hit.data }, stats, context, null);
    }
  };
}

// ── Vigilancia del canal que se está viendo ────────────────────────────────────────────────────────────
interface TsLike {
  statisticsInfo?: { speed?: number };
}

export class PlayMonitor {
  private stalls = 0;
  private stalls0 = 0;
  private level = -1;
  private levelDowns = 0;
  private levelDowns0 = 0;
  private ratios: number[] = [];
  private ratioMark = 0;
  private dropped0 = 0;
  private speed0 = 0;
  private slowTicks = 0;
  private readonly onWait = () => void this.stalls++;
  private readonly onFrag = (_e: string, d: { frag: { duration: number }; stats: { loading: { start: number; end: number } } }) => {
    const ms = d.stats.loading.end - d.stats.loading.start;
    if (d.frag.duration > 0 && ms > 0) this.ratios.push(ms / (d.frag.duration * 1000));
    if (this.ratios.length > 12) this.ratios.shift();
  };
  private readonly onLevel = (_e: string, d: { level: number }) => {
    if (this.level >= 0 && d.level < this.level) this.levelDowns++;
    this.level = d.level;
  };

  constructor(
    readonly video: HTMLVideoElement,
    readonly kind: Kind,
    private readonly hls: Hls | null,
    private readonly ts: TsLike | null,
  ) {}

  attach() {
    this.video.addEventListener("waiting", this.onWait);
    this.video.addEventListener("stalled", this.onWait);
    this.hls?.on("hlsFragLoaded" as never, this.onFrag as never);
    this.hls?.on("hlsLevelSwitched" as never, this.onLevel as never);
    this.level = this.hls?.currentLevel ?? -1;
  }
  detach() {
    this.video.removeEventListener("waiting", this.onWait);
    this.video.removeEventListener("stalled", this.onWait);
    this.hls?.off("hlsFragLoaded" as never, this.onFrag as never);
    this.hls?.off("hlsLevelSwitched" as never, this.onLevel as never);
  }

  private droppedNow(): number {
    return this.video.getVideoPlaybackQuality?.().droppedVideoFrames ?? 0;
  }
  private speedBps(): number {
    return (this.ts?.statisticsInfo?.speed ?? 0) * 8 * 1000; // KB/s → bit/s
  }

  bufferAhead(): number {
    const b = this.video.buffered;
    return b.length ? b.end(b.length - 1) - this.video.currentTime : 0;
  }
  bitrate(): number {
    if (this.hls) {
      const l = this.hls.levels?.[this.hls.currentLevel];
      if (l?.bitrate) return l.bitrate;
    }
    const s = this.speedBps();
    return s > 300_000 ? Math.min(s, 25_000_000) : TH.DEFAULT_BITRATE;
  }
  bandwidth(): number | null {
    const b = this.hls?.bandwidthEstimate;
    return b && isFinite(b) && b > 0 ? b : null;
  }
  healthyToStart(): boolean {
    const need = this.kind === "hls" ? TH.START_BUFFER_HLS : TH.START_BUFFER_TS;
    return !this.video.paused && this.video.readyState >= 3 && this.bufferAhead() >= need;
  }

  /** Marca el inicio de una ronda: lo que ocurra a partir de aquí cuenta como degradación. */
  mark() {
    this.stalls0 = this.stalls;
    this.levelDowns0 = this.levelDowns;
    this.dropped0 = this.droppedNow();
    this.speed0 = this.speedBps();
    this.slowTicks = 0;
    this.ratioMark = this.ratios.length;
  }

  /** Motivo por el que el canal actual está empeorando, o null si va bien. */
  degraded(): string | null {
    if (this.stalls > this.stalls0) return "el vídeo esperó datos";
    const minBuf = this.kind === "hls" ? TH.CANCEL_BUFFER_HLS : TH.CANCEL_BUFFER_TS;
    if (!this.video.paused && this.bufferAhead() < minBuf) return "colchón bajo";
    if (this.levelDowns > this.levelDowns0) return "bajó la calidad";
    if (this.droppedNow() - this.dropped0 > TH.DROPPED_MAX) return "fotogramas perdidos";
    const last = this.ratios[this.ratios.length - 1];
    if (last != null) {
      const before = this.ratios.slice(0, Math.max(0, this.ratioMark));
      const base = before.length >= 2 ? before.reduce((a, b) => a + b, 0) / before.length : 0;
      if (last > TH.FRAG_RATIO_MAX || (base > 0 && last > 0.3 && last > base * TH.FRAG_RATIO_RISE)) return "los fragmentos tardan más";
    }
    if (this.kind === "mpegts" && this.speed0 > 0) {
      this.slowTicks = this.speedBps() < this.speed0 * TH.SPEED_DROP ? this.slowTicks + 1 : 0;
      if (this.slowTicks >= 3) return "baja la velocidad del flujo";
    }
    return null;
  }
}

// ── Precargador ────────────────────────────────────────────────────────────────────────────────────────
export interface PreloadTarget {
  item: MediaItem;
  engine: string; // primer motor que usaría el canal (engineChain)
}

class HttpReject extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

interface Bounded {
  complete: boolean;
  bytes: ArrayBuffer | null;
  read: number;
  ttfb: number;
  ms: number;
}

/** GET con rango de bytes y límite estricto: lee como mucho `cap` bytes y corta la conexión. */
export async function fetchBounded(url: string, cap: number, signal: AbortSignal): Promise<Bounded> {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  signal.addEventListener("abort", onAbort);
  const t0 = performance.now();
  try {
    const r = await fetch(url, { headers: { Range: `bytes=0-${cap - 1}` }, signal: ctrl.signal });
    if (!r.ok) throw new HttpReject(r.status);
    const ttfb = performance.now() - t0;
    const total = Number(/\/(\d+)$/.exec(r.headers.get("content-range") ?? "")?.[1] ?? NaN);
    const reader = r.body!.getReader();
    const chunks: Uint8Array[] = [];
    let read = 0;
    let finished = false;
    while (read < cap) {
      const { done, value } = await reader.read();
      if (done) {
        finished = true;
        break;
      }
      chunks.push(value);
      read += value.length;
    }
    if (!finished) ctrl.abort(); // límite alcanzado: no se baja ni un byte más
    const ms = performance.now() - t0;
    const complete = finished || (isFinite(total) && read >= total);
    let bytes: ArrayBuffer | null = null;
    if (complete) {
      const out = new Uint8Array(read);
      let o = 0;
      for (const c of chunks) (out.set(c, o), (o += c.length));
      bytes = out.buffer;
    }
    return { complete, bytes, read, ttfb, ms };
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

async function fetchTextSmall(url: string, signal: AbortSignal): Promise<{ text: string; ms: number; ttfb: number }> {
  const t0 = performance.now();
  const r = await fetch(url, { signal });
  if (!r.ok) throw new HttpReject(r.status);
  const ttfb = performance.now() - t0;
  const text = (await r.text()).slice(0, 256 * 1024);
  return { text, ms: performance.now() - t0, ttfb };
}

export class NextChannelPreloader {
  private timer = 0;
  private watchdog = 0;
  private ctrl: AbortController | null = null;
  private stopped = false;
  private running = false;
  private budget = 0;
  private readonly startedAt = Date.now();
  private probeBps: { v: number; at: number } | null = null;
  private activeTier: Tier = "none";

  constructor(
    private readonly mon: PlayMonitor,
    private readonly getTarget: () => PreloadTarget | null,
  ) {}

  start() {
    active = this;
    this.schedule(TH.SETTLE_MS);
  }

  stop() {
    this.stopped = true;
    window.clearTimeout(this.timer);
    window.clearInterval(this.watchdog);
    this.ctrl?.abort();
    if (active === this) active = null;
  }

  /** El objetivo cambió (canal enfocado en la guía): si no hay ronda en curso, adelantarla. */
  kick() {
    if (this.stopped || this.running) return;
    this.schedule(300);
  }

  private schedule(ms: number) {
    window.clearTimeout(this.timer);
    if (!this.stopped) this.timer = window.setTimeout(() => void this.tick(), ms);
  }

  private capacity(): number | null {
    const c: number[] = [];
    const bw = this.mon.bandwidth();
    if (bw) c.push(bw);
    if (this.probeBps && Date.now() - this.probeBps.at < 120_000) c.push(this.probeBps.v);
    const dl = conn()?.downlink;
    if (dl && dl > 0) c.push(dl * 1e6);
    return c.length ? Math.min(...c) : null;
  }

  private tierNow(): { tier: Tier; reason: string } {
    const n = conn();
    return decideTier({ bitrate: this.mon.bitrate(), capacity: this.capacity(), saveData: n?.saveData, effectiveType: n?.effectiveType });
  }

  private async eligible(t: PreloadTarget): Promise<boolean> {
    const it = t.item;
    if (it.type !== "live" || !it.url || !/^https?:/i.test(it.url)) return false;
    if (banned(it.sourceId)) return false;
    const src = useApp.getState().sources.find((s) => s.id === it.sourceId);
    if (src?.kind === "xtream") return allowsTwoConnections(src as XtreamSource);
    // Fuentes M3U: sólo HLS (los .ts directos mantienen una sesión abierta y su límite se desconoce).
    return t.engine === "hls";
  }

  private async tick() {
    if (this.stopped || this.running) return;
    if (Date.now() - this.startedAt > TH.MAX_ACTIVE_MS || this.budget >= TH.BUDGET_BYTES) return this.stop();
    if (inCooldown()) return this.schedule(Math.max(2000, cool.until - Date.now()));
    if (!this.mon.healthyToStart() || this.mon.degraded()) return this.schedule(2000);
    const decision = this.tierNow();
    if (decision.tier === "none") return this.schedule(5000);
    const target = this.getTarget();
    if (!target || !(await this.eligible(target)) || this.stopped) return this.schedule(8000);
    // El motor del canal objetivo manda: el que usaría al abrirse (HLS o TS).
    const targetKind: Kind | null = target.engine === "hls" ? "hls" : target.engine === "ts-alt" || target.engine === "mpegts" ? "mpegts" : null;
    if (!targetKind) return this.schedule(8000);

    this.running = true;
    this.activeTier = decision.tier;
    this.ctrl = new AbortController();
    const signal = this.ctrl.signal;
    this.mon.mark();
    let cancelled = false;
    this.watchdog = window.setInterval(() => {
      const why = this.mon.degraded() ?? (rank[this.tierNow().tier] < rank[this.activeTier] ? "la red empeoró" : null);
      if (why && !cancelled) {
        cancelled = true;
        this.ctrl?.abort();
        triggerCooldown();
        console.info("[Titan] precarga cancelada:", why);
      }
    }, 500);
    try {
      await initNet();
      if (targetKind === "hls") await this.roundHls(target.item, decision.tier, signal);
      else await this.roundTs(target.item, decision.tier, signal);
    } catch (e) {
      if (e instanceof HttpReject && [401, 403, 429, 458, 509].includes(e.status)) {
        ban(target.item.sourceId);
        triggerCooldown();
      } else if (!(e instanceof HttpReject) && !(signal.aborted || (e as Error).name === "AbortError")) {
        triggerCooldown(); // fallo de red: no insistir enseguida
      }
    } finally {
      window.clearInterval(this.watchdog);
      this.running = false;
      this.ctrl = null;
    }
    if (!this.stopped) this.schedule(cancelled ? Math.max(2000, cool.until - Date.now()) : TH.ROUND_EVERY_MS);
  }

  private noteProbe(b: Bounded) {
    if (b.read >= 64 * 1024 && b.ms - b.ttfb > 20) this.probeBps = { v: (b.read * 8 * 1000) / (b.ms - b.ttfb), at: Date.now() };
    this.budget += b.read;
  }

  private async roundHls(item: MediaItem, tier: Tier, signal: AbortSignal) {
    const opts = { ua: item.ua, ref: item.referer };
    const masterUrl = proxify(item.url!, opts);
    const m = await fetchTextSmall(masterUrl, signal);
    cachePut(masterUrl, m.text, m.ms, m.ttfb);
    this.budget += m.text.length;
    if (tier === "probe") return;

    let mediaText = m.text;
    if (m.text.includes("#EXT-X-STREAM-INF")) {
      // Calidad más baja (la misma con la que arranca hls.js en directo: startLevel 0).
      const lines = m.text.split(/\r?\n/);
      let best: { bw: number; url: string } | null = null;
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i].startsWith("#EXT-X-STREAM-INF")) continue;
        const bw = Number(/BANDWIDTH=(\d+)/.exec(lines[i])?.[1] ?? Infinity);
        const url = lines.slice(i + 1).find((l) => l.trim() && !l.startsWith("#"))?.trim();
        if (url && (!best || bw < best.bw)) best = { bw, url };
      }
      if (!best) return;
      const lv = await fetchTextSmall(best.url, signal);
      cachePut(best.url, lv.text, lv.ms, lv.ttfb);
      this.budget += lv.text.length;
      mediaText = lv.text;
    }
    // Primer fragmento que cargaría hls.js (3 segmentos antes del final del directo).
    if (/#EXT-X-BYTERANGE|#EXT-X-MAP/.test(mediaText)) return;
    const segs = mediaText.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#"));
    if (!segs.length) return;
    const segUrl = segs[Math.max(0, segs.length - 3)].trim();
    const cap = TH.HLS_CAP[tier === "full" ? "full" : "minimal"];
    if (this.budget + cap > TH.BUDGET_BYTES) return;
    const b = await fetchBounded(segUrl, cap, signal);
    this.noteProbe(b);
    if (b.complete && b.bytes) cachePut(segUrl, b.bytes, b.ms, b.ttfb);
  }

  private async roundTs(item: MediaItem, tier: Tier, signal: AbortSignal) {
    const opts = { ua: item.ua, ref: item.referer };
    const tsUrl = item.url!.replace(/\.m3u8(\?|$)/i, ".ts$1");
    const cap = TH.TS_CAP[tier === "none" ? "probe" : tier];
    if (this.budget + cap > TH.BUDGET_BYTES) return;
    const b = await fetchBounded(proxify(tsUrl, opts), cap, signal);
    this.noteProbe(b);
  }
}
