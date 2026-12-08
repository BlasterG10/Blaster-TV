import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, Play, Star, X } from "lucide-react";
import { captureFocus } from "@/lib/spatialNav";
import { useApp } from "@/stores/app";
import { cleanMetaText, omdbMovie, tvmazeShow, type Meta } from "@/lib/metadata";
import { xtreamEpisodes, xtreamVodInfo } from "@/lib/xtream";
import { jellyfinEpisodes } from "@/lib/jellyfin";
import { classifyContent } from "@/lib/parental";
import type { JellyfinSource, MediaItem, XtreamSource } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Poster } from "./Cards";
import { cn, errMsg } from "@/lib/utils";

/**
 * Lo que se abre al tocar el nombre de lo que se está viendo (2.0.22): para un capítulo, la ficha
 * de su serie (temporadas, capítulos, sinopsis); para una película, su propia ficha.
 */
export function detailTarget(item: MediaItem): { item: MediaItem; season?: number } | null {
  if (item.type === "live") return null;
  if (item.type === "episode") {
    const key = item.seriesKey;
    const cat = useApp.getState().catalog;
    const found = key ? cat?.series.find((s) => s.key === key) : undefined;
    if (found) return { item: found, season: item.season };
    if (!key) return null;
    const raw = key.split(":").pop();
    return {
      item: { key, type: "series", title: item.seriesTitle || item.title, sourceId: item.sourceId, rawId: raw, poster: item.poster } as MediaItem,
      season: item.season,
    };
  }
  return { item };
}

/**
 * 2.0.27: lista de capítulos de la serie de un capítulo, para poder pasar al anterior / siguiente
 * cuando se abre desde «Continuar viendo». Si tarda o falla, sólo ese capítulo.
 */
export async function episodeQueue(ep: MediaItem): Promise<MediaItem[]> {
  if (ep.type !== "episode") return [];
  const t = detailTarget(ep);
  const st = useApp.getState();
  const source = st.sources.find((x) => x.id === ep.sourceId);
  if (!t || !source) return [];
  const p =
    source.kind === "xtream"
      ? xtreamEpisodes(source as XtreamSource, t.item)
      : source.kind === "jellyfin"
        ? jellyfinEpisodes(source as JellyfinSource, t.item)
        : Promise.resolve(st.catalog?.episodesBySeries?.[t.item.key] ?? []);
  try {
    const eps = await Promise.race([p, new Promise<MediaItem[]>((r) => setTimeout(() => r([]), 6000))]);
    if (!eps.length) return [];
    const i = eps.findIndex((x) => x.key === ep.key || (!!ep.url && x.url === ep.url));
    if (i >= 0) {
      const out = eps.slice();
      out[i] = { ...eps[i], ...ep }; // el mismo objeto que hay en el historial
      return out;
    }
    const j = eps.findIndex((x) => x.season === ep.season && x.episode === ep.episode);
    return j >= 0 ? eps.map((x, k) => (k === j ? ep : x)) : [];
  } catch {
    return [];
  }
}

/** Ficha abierta desde el reproductor, disponible en cualquier pantalla. */
export function GlobalDetail() {
  const detail = useApp((s) => s.detail);
  const close = useApp((s) => s.closeDetail);
  if (!detail) return null;
  return <DetailSheet key={detail.item.key} item={detail.item} initialSeason={detail.season} onClose={close} />;
}

export function DetailSheet({ item, onClose, initialSeason }: { item: MediaItem; onClose: () => void; initialSeason?: number }) {
  const play = useApp((s) => s.play);
  const toggleFavorite = useApp((s) => s.toggleFavorite);
  const fav = useApp((s) => s.favorites.some((f) => f.key === item.key));
  const omdbKey = useApp((s) => s.settings.omdbKey);
  const source = useApp((s) => s.sources.find((x) => x.id === item.sourceId));
  const catalog = useApp((s) => s.catalog);
  const history = useApp((s) => s.history);

  const [meta, setMeta] = useState<Meta | null>(null);
  const [metaLoading, setMetaLoading] = useState(false);
  const [episodes, setEpisodes] = useState<MediaItem[] | null>(null);
  const [epError, setEpError] = useState<string | null>(null);
  const [season, setSeason] = useState<number | null>(null);

  const isSeries = item.type === "series";

  useEffect(() => {
    let alive = true;
    setMeta(null);
    setMetaLoading(true);
    let pending = 0;
    const load = (request: Promise<Meta | null>, providerFirst = false) => {
      pending++;
      request.then((result) => {
        if (!alive || !result) return;
        setMeta((current) => {
          const preferred = providerFirst ? result : current ?? result;
          const fallback = preferred === result ? current : result;
          return {
            ...fallback,
            ...preferred,
            plot: preferred.plot || fallback?.plot,
            contentRating: preferred.contentRating && preferred.contentRating !== "Unrated" ? preferred.contentRating : fallback?.contentRating,
          };
        });
      }).finally(() => {
        if (alive && --pending === 0) setMetaLoading(false);
      });
    };
    if (isSeries) {
      load(tvmazeShow(item.title));
    } else {
      if (source?.kind === "xtream") load(xtreamVodInfo(source as XtreamSource, item).catch(() => null), true);
      load(omdbMovie(item.title, omdbKey));
    }
    if (pending === 0) setMetaLoading(false);
    return () => {
      alive = false;
    };
  }, [isSeries, item, omdbKey, source]);

  useEffect(() => {
    if (!isSeries || !source) return;
    setEpisodes(null);
    setEpError(null);
    const p =
      source.kind === "xtream"
        ? xtreamEpisodes(source as XtreamSource, item)
        : source.kind === "jellyfin"
          ? jellyfinEpisodes(source as JellyfinSource, item)
          : Promise.resolve(catalog?.episodesBySeries?.[item.key] ?? []);
    p.then((eps) => {
      setEpisodes(eps);
      setSeason(initialSeason != null && eps.some((x) => (x.season ?? 1) === initialSeason) ? initialSeason : eps[0]?.season ?? 1);
    }).catch((e) => setEpError(errMsg(e)));
  }, [catalog, isSeries, item, source]);

  // Cerrar con Esc / atrás. Se registra UNA sola vez (antes se repetía en cada repintado
  // y se acumulaban entradas en el historial: había que pulsar Atrás varias veces).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // Se guarda el foco al pintar (antes de que "Reproducir" lo tome con autoFocus).
  const [restore] = useState(captureFocus);
  useEffect(() => {
    history_push();
    const onPop = () => {
      if (window.history.state?.titanSheet) return; // volvimos desde el reproductor
      onCloseRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (useApp.getState().player.item) return;
      if (e.key === "Escape" || e.key === "Backspace" || e.key === "GoBack") {
        e.preventDefault();
        window.history.back();
      }
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("keydown", onKey);
      restore();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const seasons = useMemo(() => [...new Set((episodes ?? []).map((e) => e.season ?? 1))].sort((a, b) => a - b), [episodes]);
  const seasonEps = useMemo(() => (episodes ?? []).filter((e) => (e.season ?? 1) === season), [episodes, season]);
  // 2.0.23: flechas para pasar de temporada sin tener que buscar cada botón.
  const seasonIdx = season == null ? -1 : seasons.indexOf(season);
  const goSeason = (d: number) => {
    const n = seasons[seasonIdx + d];
    if (n != null) setSeason(n);
  };
  const chipsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = chipsRef.current?.querySelector<HTMLElement>(`[data-season="${season}"]`);
    el?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [season]);
  const resume = history.find((h) => h.item.key === item.key);
  const lastEp = isSeries ? history.find((h) => h.item.seriesKey === item.key) : undefined;

  const poster = item.poster || meta?.poster;
  const plot = cleanMetaText(meta?.plot || item.plot);
  const year = item.year || meta?.year;
  const rating = item.rating && Number(item.rating) > 0 ? item.rating : meta?.rating;
  const contentRating = meta?.contentRating && meta.contentRating !== "Unrated" ? meta.contentRating : item.contentRating ?? classifyContent(item.title, item.group);
  const playableItem = meta?.contentRating && meta.contentRating !== "Unrated" ? { ...item, contentRating: meta.contentRating } : item;

  return (
    <div data-nav-layer className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-6" onClick={() => window.history.back()}>
      <div
        className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-3xl bg-card shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {(item.backdrop || poster) && (
          <div className="pointer-events-none absolute inset-x-0 top-0 h-72 overflow-hidden opacity-30">
            <img src={item.backdrop || poster} alt="" className="poster-fade h-full w-full scale-110 object-cover blur-2xl" />
          </div>
        )}
        <button aria-label="Cerrar" onClick={() => window.history.back()} className="absolute right-3 top-3 z-10 grid size-10 place-items-center rounded-full bg-black/40 text-white hover:bg-black/60">
          <X className="size-5" />
        </button>

        <div className="relative overflow-y-auto p-5 sm:p-7">
          <div className="flex flex-col gap-6 sm:flex-row">
            <div className="mx-auto w-40 shrink-0 sm:mx-0 sm:w-52">
              <div className="aspect-[2/3] overflow-hidden rounded-2xl bg-muted shadow-lg">
                <Poster src={poster} title={item.title} className="h-full w-full" />
              </div>
            </div>
            <div className="min-w-0 flex-1 space-y-4">
              <div>
                <h2 className="text-2xl font-bold leading-tight sm:text-3xl">{item.title}</h2>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  {year && <span>{year}</span>}
                  <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold">{contentRating === "Unrated" ? "Sin clasificar" : contentRating}</span>
                  {rating && <span className="rounded-full bg-[#fdd663]/15 px-2 py-0.5 font-semibold text-[#f9ab00] dark:text-[#fdd663]">★ {rating}</span>}
                  {meta?.runtime && meta.runtime !== "N/A" && <span>{meta.runtime}</span>}
                  {meta?.genre && <span className="truncate">{meta.genre}</span>}
                </div>
              </div>
              {plot && <p className="text-sm leading-relaxed text-muted-foreground">{plot}</p>}
              {!plot && metaLoading && <p className="text-sm text-muted-foreground">Cargando sinopsis…</p>}
              {meta?.cast && meta.cast !== "N/A" && <p className="text-xs text-muted-foreground"><span className="font-semibold text-foreground">Reparto:</span> {meta.cast}</p>}

              <div className="flex flex-wrap gap-2">
                {!isSeries && (
                  <Button size="lg" autoFocus onClick={() => play(playableItem)}>
                    <Play className="fill-current" />
                    {resume?.position && resume.position > 5 ? "Continuar" : "Reproducir"}
                  </Button>
                )}
                {isSeries && lastEp && (
                  <Button size="lg" autoFocus onClick={() => play(lastEp.item, episodes ?? [])}>
                    <Play className="fill-current" /> Continuar T{lastEp.item.season} E{lastEp.item.episode}
                  </Button>
                )}
                {isSeries && !lastEp && episodes && episodes.length > 0 && (
                  <Button size="lg" autoFocus onClick={() => play(episodes[0], episodes)}>
                    <Play className="fill-current" /> Reproducir T{episodes[0].season ?? 1} E{episodes[0].episode ?? 1}
                  </Button>
                )}
                <Button size="lg" variant="secondary" onClick={() => toggleFavorite(item)}>
                  <Star className={cn(fav && "fill-[#fdd663] text-[#fdd663]")} />
                  {fav ? "En favoritos" : "Favorito"}
                </Button>
              </div>
              {meta && <p className="text-[11px] text-muted-foreground/70">Ficha: {meta.source}</p>}
            </div>
          </div>

          {isSeries && (
            <div className="mt-7 space-y-4">
              {!episodes && !epError && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" /> Cargando episodios…
                </div>
              )}
              {epError && <p className="text-sm text-destructive">No se pudieron cargar los episodios: {epError}</p>}
              {episodes && episodes.length === 0 && <p className="text-sm text-muted-foreground">Esta serie no tiene episodios disponibles.</p>}
              {seasons.length > 0 && (
                <div className="flex items-center gap-2">
                  {seasons.length > 1 && (
                    <button
                      aria-label="Temporada anterior"
                      aria-disabled={seasonIdx <= 0}
                      onClick={() => goSeason(-1)}
                      className="grid size-10 shrink-0 place-items-center rounded-full bg-secondary text-foreground hover:bg-hover focus-visible:ring-2 focus-visible:ring-primary aria-disabled:opacity-30"
                    >
                      <ChevronLeft className="size-5" />
                    </button>
                  )}
                  <div ref={chipsRef} className="scrollbar-none flex min-w-0 flex-1 gap-2 overflow-x-auto">
                    {seasons.map((s) => (
                      <button
                        key={s}
                        data-season={s}
                        onClick={() => setSeason(s)}
                        className={cn("h-9 shrink-0 rounded-full px-4 text-sm font-medium", s === season ? "bg-accent text-accent-foreground" : "bg-secondary text-muted-foreground hover:bg-hover")}
                      >
                        Temporada {s}
                      </button>
                    ))}
                  </div>
                  {seasons.length > 1 && (
                    <button
                      aria-label="Temporada siguiente"
                      aria-disabled={seasonIdx >= seasons.length - 1}
                      onClick={() => goSeason(1)}
                      className="grid size-10 shrink-0 place-items-center rounded-full bg-secondary text-foreground hover:bg-hover focus-visible:ring-2 focus-visible:ring-primary aria-disabled:opacity-30"
                    >
                      <ChevronRight className="size-5" />
                    </button>
                  )}
                </div>
              )}
              {seasons.length > 1 && seasonIdx >= 0 && (
                <p className="-mt-2 text-xs text-muted-foreground">
                  Temporada {season} de {seasons.length} · {seasonEps.length} {seasonEps.length === 1 ? "capítulo" : "capítulos"}
                </p>
              )}
              <div className="grid gap-2">
                {seasonEps.map((ep) => {
                  const h = history.find((x) => x.item.key === ep.key);
                  const pct = h?.position && h.duration ? (h.position / h.duration) * 100 : 0;
                  return (
                    <button key={ep.key} onClick={() => play(ep, episodes!)} className="flex items-center gap-3 rounded-2xl p-2 text-left hover:bg-hover focus-visible:bg-hover">
                      <div className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-xl bg-muted">
                        <Poster src={ep.poster} title={`E${ep.episode}`} className="h-full w-full" />
                        {pct > 0 && <div className="absolute inset-x-0 bottom-0 h-1 bg-black/50"><div className="h-full bg-primary" style={{ width: `${pct}%` }} /></div>}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-primary">Episodio {ep.episode}</p>
                        <p className="truncate text-sm font-medium">{ep.title}</p>
                        {cleanMetaText(ep.plot) && <p className="line-clamp-2 text-xs text-muted-foreground">{cleanMetaText(ep.plot)}</p>}
                      </div>
                      <Play className="mr-2 size-5 shrink-0 text-muted-foreground" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function history_push() {
  window.history.pushState({ titanSheet: true }, "");
}
