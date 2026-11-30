import { useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { Clapperboard, Film } from "lucide-react";
import { useApp } from "@/stores/app";
import { PageHeader } from "@/components/layout/AppLayout";
import { CatalogGate } from "@/components/media/CatalogGate";
import { Chips, EmptyState, PosterCard } from "@/components/media/Cards";
import { DetailSheet } from "@/components/media/DetailSheet";
import { useIncremental } from "@/hooks/useIncremental";
import type { MediaItem } from "@/lib/types";
import { countGroups, makeGrouper, type GroupMode } from "@/lib/grouping";

const ALL = "__all";

export default function VodPage({ kind }: { kind: "movie" | "series" }) {
  return (
    <CatalogGate>
      <Vod key={kind} kind={kind} />
    </CatalogGate>
  );
}

function Vod({ kind }: { kind: "movie" | "series" }) {
  const catalog = useApp((s) => s.catalog)!;
  const sources = useApp((s) => s.sources);
  const mode: GroupMode = "category";
  const favorites = useApp((s) => s.favorites);
  const history = useApp((s) => s.history);
  // "Ver todo" de una fila del Inicio abre directamente esa categoría.
  const loc = useLocation();
  const [cat, setCat] = useState<string>(() => (loc.state as { cat?: string } | null)?.cat ?? ALL);
  const [sort, setSort] = useState<"default" | "az" | "year">("default");
  const [open, setOpen] = useState<MediaItem | null>(null);

  const all = kind === "movie" ? catalog.movies : catalog.series;
  const favKeys = useMemo(() => new Set(favorites.map((f) => f.key)), [favorites]);
  const progress = useMemo(() => {
    const m = new Map<string, number>();
    for (const h of history) if (h.position && h.duration) m.set(h.item.key, (h.position / h.duration) * 100);
    return m;
  }, [history]);

  const groupOf = useMemo(() => makeGrouper(mode, catalog, sources, {}), [mode, catalog, sources]);
  const chips = useMemo(
    () => [{ id: ALL, name: "Todo", count: all.length }, ...countGroups(all, groupOf, mode !== "category")],
    [all, groupOf, mode],
  );

  const list = useMemo(() => {
    let l = cat === ALL ? all : all.filter((i) => groupOf(i) === cat);
    if (sort === "az") l = [...l].sort((a, b) => a.title.localeCompare(b.title));
    if (sort === "year") l = [...l].sort((a, b) => Number(b.year ?? 0) - Number(a.year ?? 0));
    return l;
  }, [all, cat, groupOf, sort]);

  const { visible, sentinel, hasMore } = useIncremental(list, 90);
  const Icon = kind === "movie" ? Film : Clapperboard;

  if (!all.length) return <EmptyState icon={Icon} title={kind === "movie" ? "Esta fuente no tiene películas" : "Esta fuente no tiene series"} />;

  return (
    <div>
      <PageHeader title={kind === "movie" ? "Películas" : "Series"} subtitle={`${all.length.toLocaleString()} títulos`}>
        <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="h-10 rounded-full bg-secondary px-4 text-sm font-medium outline-none">
          <option value="default">Orden del proveedor</option>
          <option value="az">A–Z</option>
          <option value="year">Más recientes</option>
        </select>
      </PageHeader>
      <div className="px-4 pb-3 md:px-6">
        <Chips items={chips} value={cat} onChange={setCat} />
      </div>
      <div className="vod-grid grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-1 px-2.5 sm:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] md:px-4">
        {visible.map((i) => (
          <PosterCard key={i.key} item={i} fav={favKeys.has(i.key)} progress={progress.get(i.key)} onOpen={setOpen} />
        ))}
      </div>
      {hasMore && <div ref={sentinel} className="h-16" />}
      {open && <DetailSheet item={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
