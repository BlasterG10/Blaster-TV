import { useEffect, useMemo, useState } from "react";
import { Loader2, Tv } from "lucide-react";
import { useApp } from "@/stores/app";
import { useEpg } from "@/stores/epg";
import { nowNext } from "@/lib/epg";
import { countGroups, makeGrouper, type GroupMode } from "@/lib/grouping";
import { PageHeader } from "@/components/layout/AppLayout";
import { CatalogGate } from "@/components/media/CatalogGate";
import { ChannelRow, EmptyState } from "@/components/media/Cards";
import { warmChannelIndex } from "@/components/media/Player";
import { useIncremental } from "@/hooks/useIncremental";
import { cn, norm } from "@/lib/utils";
import type { MediaItem } from "@/lib/types";

const ALL = "__all";
const FAV = "__fav";

export default function LivePage() {
  return (
    <CatalogGate>
      <Live />
    </CatalogGate>
  );
}

function Live() {
  const catalog = useApp((s) => s.catalog)!;
  const sources = useApp((s) => s.sources);
  const favorites = useApp((s) => s.favorites);
  const customGroups = useApp((s) => s.customGroups);
  const play = useApp((s) => s.play);
  const current = useApp((s) => s.player.item?.key);
  const epg = useEpg();
  const mode: GroupMode = "category";
  const [cat, setCat] = useState<string>(() => sessionStorage.getItem("titan.liveCat") || ALL);
  const [filter, setFilter] = useState("");
  const liveAll = useApp((s) => s.catalog?.live);

  // 2.0.18: el índice de canales alternos se prepara mientras miras la lista, no al abrir el canal.
  useEffect(() => warmChannelIndex(), [liveAll]);

  useEffect(() => {
    // La guía se descarga en segundo plano la primera vez que se abre TV en vivo, pero sólo cuando
    // el equipo está libre y no hay un canal reproduciéndose: procesar el XMLTV bloquea el hilo
    // principal y provocaba tirones justo al abrir el primer canal.
    let cancelled = false;
    let timer = 0;
    let idle = 0;
    const urls = [catalog.epgUrl, ...(catalog.epgUrls ?? [])];
    const playing = () => !!useApp.getState().player.item;
    const retry = () => { timer = window.setTimeout(attempt, 5000); };
    const run = () => {
      if (cancelled) return;
      if (playing()) return retry();
      useEpg.getState().ensure(urls);
    };
    const attempt = () => {
      if (cancelled) return;
      if (playing()) return retry();
      if ("requestIdleCallback" in window) idle = window.requestIdleCallback(run, { timeout: 8000 });
      else run();
    };
    timer = window.setTimeout(attempt, 600);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (idle && "cancelIdleCallback" in window) window.cancelIdleCallback(idle);
    };
  }, [catalog]);

  useEffect(() => sessionStorage.setItem("titan.liveCat", cat), [cat]);

  const favKeys = useMemo(() => new Set(favorites.map((f) => f.key)), [favorites]);
  const groupOf = useMemo(() => makeGrouper(mode, catalog, sources, customGroups.assign), [mode, catalog, sources, customGroups.assign]);
  const groups = useMemo(
    () => countGroups(catalog.live, groupOf, false),
    [catalog.live, groupOf],
  );

  const list = useMemo(() => {
    let l: MediaItem[] = cat === ALL ? catalog.live : cat === FAV ? catalog.live.filter((c) => favKeys.has(c.key)) : catalog.live.filter((c) => groupOf(c) === cat);
    const q = norm(filter.trim());
    if (q) l = l.filter((c) => norm(c.title).includes(q));
    return l;
  }, [cat, catalog.live, favKeys, filter, groupOf]);

  const { visible, sentinel, hasMore } = useIncremental(list, 150);

  if (!catalog.live.length) {
    return <EmptyState icon={Tv} title="Esta fuente no tiene canales en vivo" />;
  }

  const catBtn = (id: string, name: string) => (
    <button
      key={id}
      data-nav-active={cat === id}
      onClick={() => setCat(id)}
      className={cn(
        "flex h-10 w-full items-center gap-2 rounded-full px-4 text-left text-sm transition-colors",
        cat === id ? "bg-accent font-semibold text-accent-foreground" : "text-muted-foreground hover:bg-hover",
      )}
    >
      <span className="flex-1 truncate">{name}</span>
    </button>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader title="TV en vivo">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {epg.status === "loading" && (
            <>
              <Loader2 className="size-3.5 animate-spin" /> Cargando guía…
            </>
          )}
          {epg.status === "ready" && epg.index && "Guía disponible"}
          {epg.status === "error" && "Guía no disponible"}
        </div>
      </PageHeader>
      <div className="flex min-h-0 flex-1 gap-2 px-2 md:px-4">
        {/* Grupos: columna en escritorio/TV, selector en móvil */}
        <div data-nav-group="live-cats" className="hidden w-64 shrink-0 space-y-0.5 overflow-y-auto pb-4 lg:block tv:block tv:w-52">
          {catBtn(ALL, "Todos")}
          {catBtn(FAV, "Favoritos")}
          {groups.map((g) => catBtn(g.id, g.name))}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex gap-2 px-2 pb-2">
            <select value={cat} onChange={(e) => setCat(e.target.value)} className="h-11 min-w-0 flex-1 rounded-xl bg-secondary px-3 text-sm font-medium outline-none lg:hidden tv:hidden">
              <option value={ALL}>Todos</option>
              <option value={FAV}>Favoritos</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filtrar canales"
              className="h-11 min-w-0 flex-1 rounded-xl bg-secondary px-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <div data-nav-group="live-list" className="min-h-0 flex-1 overflow-y-auto pb-4">
            {list.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">No hay canales en esta vista.</p>}
            <div className="grid gap-0.5 xl:grid-cols-2">
              {visible.map((c, i) => {
                const nn = c.epgId ? nowNext(epg.index?.get(c.epgId.toLowerCase())) : {};
                return <ChannelRow key={c.key} number={i + 1} item={c} active={c.key === current} fav={favKeys.has(c.key)} now={nn.now} next={nn.next} onPlay={(it) => play(it, list)} />;
              })}
            </div>
            {hasMore && <div ref={sentinel} className="h-10" />}
          </div>
        </div>
      </div>
    </div>
  );
}
