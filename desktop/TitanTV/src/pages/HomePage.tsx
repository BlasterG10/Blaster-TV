import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronRight, Clapperboard, Film, Info, Play, Star, Tv } from "lucide-react";
import { inScope, useApp } from "@/stores/app";
import { CatalogGate } from "@/components/media/CatalogGate";
import { Poster, PosterCard } from "@/components/media/Cards";
import { DetailSheet, episodeQueue } from "@/components/media/DetailSheet";
import { countGroups, makeGrouper } from "@/lib/grouping";
import { cn } from "@/lib/utils";
import type { MediaItem } from "@/lib/types";

export default function HomePage() {
  return (
    <CatalogGate>
      <Home />
    </CatalogGate>
  );
}

const ROW = 20;

/** Número pseudoaleatorio estable por día: el Inicio cambia cada día pero no en cada visita. */
function seeded(seed: number) {
  let x = seed || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 1_000_000) / 1_000_000;
  };
}
const today = () => {
  const d = new Date();
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
};
/** `n` elementos al azar (sin barajar la lista entera: rápido con catálogos de 50 000 títulos). */
function sample<T>(list: T[], n: number, rnd: () => number): T[] {
  if (list.length <= n) return [...list].sort(() => rnd() - 0.5);
  const picked = new Set<number>();
  while (picked.size < n) picked.add(Math.floor(rnd() * list.length));
  return [...picked].map((i) => list[i]);
}
const withPosterFirst = (l: MediaItem[]) => [...l.filter((i) => i.poster), ...l.filter((i) => !i.poster)];
const ratingOf = (i: MediaItem) => Number(i.rating ?? 0) || 0;
const yearOf = (i: MediaItem) => Number(String(i.year ?? "").slice(0, 4)) || 0;

/** Fila horizontal. Sólo se pinta cuando está cerca de la pantalla (fluido en Fire TV). */
function Shelf({ title, to, onSeeAll, icon: Icon, children }: { title: string; to?: string; onSeeAll?: () => void; icon?: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const nav = useNavigate();
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && setNear(true), { rootMargin: "900px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  return (
    <section ref={ref} className="space-y-2" style={{ minHeight: near ? undefined : "15rem" }}>
      <div className="flex items-center justify-between px-4 md:px-6">
        <h2 className="flex items-center gap-2 text-lg font-medium">
          {Icon && <Icon className="size-5 text-primary" />}
          {title}
        </h2>
        {(to || onSeeAll) && (
          <Link
            data-nav-tv-skip
            to={to ?? "#"}
            onClick={(e) => {
              if (onSeeAll) {
                e.preventDefault();
                onSeeAll();
              }
            }}
            className="flex items-center gap-0.5 rounded-full px-3 py-1 text-sm font-medium text-primary hover:bg-hover"
          >
            Ver todo <ChevronRight className="size-4" />
          </Link>
        )}
      </div>
      {near && (
        <div className="scrollbar-none flex gap-1 overflow-x-auto px-2.5 pb-1 md:px-4">
          {children}
          {(to || onSeeAll) && (
            // Con el mando, "Ver todo" es la última tarjeta de la fila (↓ va directo a las tarjetas).
            <button
              onClick={() => (onSeeAll ? onSeeAll() : nav(to!))}
              className="hidden w-28 shrink-0 flex-col items-center justify-center gap-2 rounded-2xl bg-secondary text-sm font-medium text-primary hover:bg-hover tv:flex"
            >
              <ChevronRight className="size-7" />
              Ver todo
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function PosterSlot({ item, onOpen, progress, fav }: { item: MediaItem; onOpen: (i: MediaItem) => void; progress?: number; fav?: boolean }) {
  return (
    <div className="w-36 shrink-0 md:w-40 tv:w-28">
      <PosterCard item={item} onOpen={onOpen} progress={progress} fav={fav} />
    </div>
  );
}

function ChannelTile({ item, onPlay }: { item: MediaItem; onPlay: (i: MediaItem) => void }) {
  return (
    <button
      data-nav-key={item.key}
      onClick={() => onPlay(item)}
      className="group flex w-40 shrink-0 flex-col gap-2 rounded-2xl p-1.5 text-left hover:bg-hover focus-visible:bg-hover tv:w-36"
    >
      <div className="relative grid aspect-video w-full place-items-center overflow-hidden rounded-xl bg-gradient-to-br from-[#0b57d0]/30 via-muted to-muted">
        <Poster src={item.poster} title="" icon={Tv} className="h-full w-full !object-contain p-3" />
        <span className="absolute left-1.5 top-1.5 rounded bg-[#d93025] px-1.5 py-0.5 text-[9px] font-bold text-white">EN VIVO</span>
      </div>
      <span className="line-clamp-1 px-1 text-xs font-medium">{item.title}</span>
    </button>
  );
}

/** Portada rotativa con los destacados del día. */
function Hero({ items, onPlay, onInfo }: { items: MediaItem[]; onPlay: (i: MediaItem) => void; onInfo: (i: MediaItem) => void }) {
  const [idx, setIdx] = useState(0);
  const [hold, setHold] = useState(false); // no cambiar mientras el mando está sobre la portada
  useEffect(() => {
    if (hold || items.length < 2) return;
    const t = window.setInterval(() => setIdx((i) => (i + 1) % items.length), 8000);
    return () => window.clearInterval(t);
  }, [hold, items.length]);
  const it = items[idx % items.length];
  if (!it) return null;
  const isSeries = it.type === "series";
  return (
    <div
      className="relative mx-4 overflow-hidden rounded-3xl bg-card md:mx-6"
      onFocus={() => setHold(true)}
      onBlur={() => setHold(false)}
      onMouseEnter={() => setHold(true)}
      onMouseLeave={() => setHold(false)}
    >
      <img key={it.key + "-bg"} src={it.backdrop || it.poster} alt="" className="animate-in fade-in absolute inset-0 h-full w-full object-cover opacity-30 duration-700" />
      <div className="absolute inset-0 bg-gradient-to-r from-card via-card/85 to-card/20" />
      <div key={it.key} className="animate-in fade-in slide-in-from-right-4 relative flex items-center gap-5 p-5 duration-500 md:p-7">
        <div className="w-28 shrink-0 overflow-hidden rounded-2xl shadow-xl md:w-36 tv:w-28">
          <Poster src={it.poster} title={it.title} className="aspect-[2/3] h-full w-full" />
        </div>
        <div className="min-w-0 space-y-3">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary">
            Destacado hoy · {isSeries ? "Serie" : "Película"}
            {it.year && <span className="text-muted-foreground">· {String(it.year).slice(0, 4)}</span>}
            {ratingOf(it) > 0 && (
              <span className="flex items-center gap-0.5 text-[#fdd663]">
                <Star className="size-3 fill-current" /> {ratingOf(it).toFixed(1)}
              </span>
            )}
          </p>
          <h2 className="line-clamp-2 text-2xl font-bold md:text-3xl">{it.title}</h2>
          {it.plot && <p className="line-clamp-2 max-w-xl text-sm text-muted-foreground">{it.plot}</p>}
          <div className="flex flex-wrap gap-2">
            <button onClick={() => (isSeries ? onInfo(it) : onPlay(it))} className="inline-flex h-11 items-center gap-2 rounded-full bg-primary px-6 text-sm font-medium text-primary-foreground hover:bg-primary/85">
              <Play className="size-4 fill-current" /> {isSeries ? "Ver episodios" : "Ver ahora"}
            </button>
            <button onClick={() => onInfo(it)} className="inline-flex h-11 items-center gap-2 rounded-full bg-secondary px-5 text-sm font-medium hover:bg-hover">
              <Info className="size-4" /> Más info
            </button>
          </div>
          {items.length > 1 && (
            <div className="flex gap-1.5 pt-1" aria-hidden>
              {items.map((x, i) => (
                <span key={x.key} className={cn("h-1.5 rounded-full transition-all", i === idx % items.length ? "w-6 bg-primary" : "w-1.5 bg-muted-foreground/40")} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

type Row =
  | { kind: "posters"; id: string; title: string; items: MediaItem[]; icon?: React.ComponentType<{ className?: string }>; to?: string; cat?: string }
  | { kind: "live"; id: string; title: string; items: MediaItem[]; liveCat: string };

function Home() {
  const catalog = useApp((s) => s.catalog)!;
  const sources = useApp((s) => s.sources);
  const history = useApp((s) => s.history);
  const favorites = useApp((s) => s.favorites);
  const play = useApp((s) => s.play);
  const sourceId = useApp((s) => s.activeSourceId);
  const nav = useNavigate();
  const [open, setOpen] = useState<MediaItem | null>(null);

  const mine = history.filter((h) => inScope(sourceId, h.item.sourceId));
  // 2.0.27: de cada serie sólo se muestra el último capítulo que se vio (el historial va del más
  // reciente al más antiguo); si ese capítulo se terminó, la serie no sale aquí.
  const continueVod = useMemo(() => {
    const seen = new Set<string>();
    const out: typeof mine = [];
    for (const h of mine) {
      if (h.item.type === "live") continue;
      const group = h.item.type === "episode" ? h.item.seriesKey || `title:${h.item.seriesTitle || h.item.title}` : h.item.key;
      if (seen.has(group)) continue;
      seen.add(group);
      if (h.position && h.duration && h.position / h.duration < 0.95) out.push(h);
    }
    return out;
  }, [history, sourceId]);
  const recentLive = mine.filter((h) => h.item.type === "live").slice(0, 16);
  const favs = favorites.filter((f) => inScope(sourceId, f.sourceId));
  const favKeys = useMemo(() => new Set(favorites.map((f) => f.key)), [favorites]);

  const { hero, rows } = useMemo(() => {
    const rnd = seeded(today() + catalog.movies.length * 7 + catalog.series.length);
    const vod = [...catalog.movies, ...catalog.series];
    const vodPosters = vod.filter((m) => m.poster);
    const groupOf = makeGrouper("category", catalog, sources, {});

    const hero = sample(vodPosters.filter((m) => ratingOf(m) >= 6.5).length >= 6 ? vodPosters.filter((m) => ratingOf(m) >= 6.5) : vodPosters, 6, rnd);

    const rows: Row[] = [];
    const pushPosters = (r: Omit<Extract<Row, { kind: "posters" }>, "kind">) => r.items.length >= 4 && rows.push({ kind: "posters", ...r });

    // Canales en vivo por categoría (las más grandes primero)
    const liveGroups = countGroups(catalog.live, groupOf, false)
      .filter((g) => g.count >= 4)
      .sort((a, b) => b.count - a.count)
      .slice(0, 3)
      .map((g) => ({ g, items: withPosterFirst(catalog.live.filter((c) => groupOf(c) === g.id)).slice(0, ROW) }));

    // Categorías de películas y series (las más grandes primero)
    const catRows = (list: MediaItem[], max: number, to: string) =>
      countGroups(list, groupOf, false)
        .filter((g) => g.count >= 5)
        .sort((a, b) => b.count - a.count)
        .slice(0, max)
        .map((g) => ({ id: `${to}:${g.id}`, title: g.name, to, cat: g.id, items: withPosterFirst(list.filter((i) => groupOf(i) === g.id)).slice(0, ROW) }));
    const movieCats = catRows(catalog.movies, 6, "/movies");
    const seriesCats = catRows(catalog.series, 4, "/series");

    const newest = (list: MediaItem[]) => withPosterFirst(list.filter((i) => yearOf(i) > 1900).sort((a, b) => yearOf(b) - yearOf(a))).slice(0, ROW);
    const topRated = vod.filter((i) => ratingOf(i) >= 7 && ratingOf(i) <= 10).sort((a, b) => ratingOf(b) - ratingOf(a));

    const live = (k: number) => {
      const l = liveGroups[k];
      if (l) rows.push({ kind: "live", id: `live:${l.g.id}`, title: `En vivo · ${l.g.name}`, items: l.items, liveCat: l.g.id });
    };

    live(0);
    pushPosters({ id: "today", title: "Recomendado para hoy", icon: Star, items: sample(vodPosters, ROW, rnd) });
    pushPosters({ id: "new-movies", title: "Estrenos en películas", icon: Film, items: newest(catalog.movies), to: "/movies" });
    if (movieCats[0]) pushPosters(movieCats[0]);
    live(1);
    pushPosters({ id: "top", title: "Mejor valoradas", icon: Star, items: withPosterFirst(topRated).slice(0, ROW) });
    pushPosters({ id: "new-series", title: "Series nuevas", icon: Clapperboard, items: newest(catalog.series).length >= 4 ? newest(catalog.series) : withPosterFirst(catalog.series).slice(0, ROW), to: "/series" });
    if (movieCats[1]) pushPosters(movieCats[1]);
    if (seriesCats[0]) pushPosters(seriesCats[0]);
    live(2);
    for (let i = 2; i < Math.max(movieCats.length, seriesCats.length + 1); i++) {
      if (movieCats[i]) pushPosters(movieCats[i]);
      if (seriesCats[i - 1]) pushPosters(seriesCats[i - 1]);
    }
    pushPosters({ id: "discover", title: "Descubre algo distinto", items: sample(vod, ROW, rnd) });
    return { hero, rows };
  }, [catalog, sources]);

  const stats = [
    { to: "/live", icon: Tv, label: "Canales" },
    { to: "/movies", icon: Film, label: "Películas" },
    { to: "/series", icon: Clapperboard, label: "Series" },
  ];
  // 2.0.27: un capítulo de «Continuar viendo» se abre con el resto de la serie, para poder pasar
  // al capítulo anterior o siguiente desde el reproductor.
  const resuming = useRef(false);
  const resumeItem = async (i: MediaItem) => {
    if (i.type !== "episode") return play(i);
    if (resuming.current) return;
    resuming.current = true;
    try {
      const q = await episodeQueue(i);
      play(i, q);
    } finally {
      resuming.current = false;
    }
  };
  const openItem = (i: MediaItem) => (i.type === "live" ? play(i, catalog.live) : setOpen(i));

  return (
    <div className="space-y-7 pb-6 pt-4">
      {hero.length > 0 && <Hero items={hero} onPlay={(i) => play(i)} onInfo={setOpen} />}

      <div className="grid grid-cols-3 gap-2 px-4 md:px-6">
        {stats.map((s) => (
          <Link key={s.to} to={s.to} className="flex flex-col items-center gap-2 rounded-2xl bg-secondary p-3 text-center transition-colors hover:bg-hover sm:flex-row sm:text-left md:p-4 tv:p-2.5">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground">
              <s.icon className="size-5" />
            </span>
            <span className="block truncate text-xs text-muted-foreground">{s.label}</span>
          </Link>
        ))}
      </div>

      {continueVod.length > 0 && (
        <Shelf title="Continuar viendo" icon={Play}>
          {continueVod.map((h) => (
            <PosterSlot key={h.item.key} item={h.item} progress={(h.position! / h.duration!) * 100} onOpen={(i) => resumeItem(i)} />
          ))}
        </Shelf>
      )}

      {recentLive.length > 0 && (
        <Shelf title="Canales recientes" to="/live" icon={Tv}>
          {recentLive.map((h) => (
            <ChannelTile key={h.item.key} item={h.item} onPlay={(i) => play(i, catalog.live)} />
          ))}
        </Shelf>
      )}

      {favs.length > 0 && (
        <Shelf title="Mis favoritos" to="/favorites" icon={Star}>
          {favs.slice(0, ROW).map((f) =>
            f.type === "live" ? <ChannelTile key={f.key} item={f} onPlay={(i) => play(i, catalog.live)} /> : <PosterSlot key={f.key} item={f} fav onOpen={openItem} />,
          )}
        </Shelf>
      )}

      {rows.map((r) =>
        r.kind === "live" ? (
          <Shelf
            key={r.id}
            title={r.title}
            icon={Tv}
            onSeeAll={() => {
              sessionStorage.setItem("titan.liveCat", r.liveCat);
              nav("/live");
            }}
          >
            {r.items.map((c) => (
              <ChannelTile key={c.key} item={c} onPlay={(i) => play(i, catalog.live)} />
            ))}
          </Shelf>
        ) : (
          <Shelf key={r.id} title={r.title} icon={r.icon} onSeeAll={r.to ? () => nav(r.to!, { state: r.cat ? { cat: r.cat } : undefined }) : undefined}>
            {r.items.map((m) => (
              <PosterSlot key={m.key} item={m} fav={favKeys.has(m.key)} onOpen={setOpen} />
            ))}
          </Shelf>
        ),
      )}

      {open && <DetailSheet item={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
