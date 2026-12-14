import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Search } from "lucide-react";
import { useApp } from "@/stores/app";
import { CatalogGate } from "@/components/media/CatalogGate";
import { ChannelRow, EmptyState, PosterCard } from "@/components/media/Cards";
import { DetailSheet } from "@/components/media/DetailSheet";
import type { MediaItem } from "@/lib/types";

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export default function SearchPage() {
  return (
    <CatalogGate>
      <SearchView />
    </CatalogGate>
  );
}

function SearchView() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const q = params.get("q") ?? "";
  const catalog = useApp((s) => s.catalog)!;
  const play = useApp((s) => s.play);
  const [open, setOpen] = useState<MediaItem | null>(null);

  const res = useMemo(() => {
    const n = norm(q.trim());
    if (n.length < 2) return null;
    const f = (l: MediaItem[]) => l.filter((i) => norm(i.title).includes(n)).slice(0, 60);
    return { live: f(catalog.live), movies: f(catalog.movies), series: f(catalog.series) };
  }, [catalog, q]);

  return (
    <div className="pb-6">
      <div className="px-4 pt-4 md:hidden">
        <div className="flex h-12 items-center gap-3 rounded-full bg-secondary px-4">
          <Search className="size-5 text-muted-foreground" />
          <input autoFocus value={q} onChange={(e) => nav(`/search?q=${encodeURIComponent(e.target.value)}`, { replace: true })} placeholder="Buscar en Titan TV" className="h-full flex-1 bg-transparent outline-none" />
        </div>
      </div>
      {!res && <EmptyState icon={Search} title="Busca en todo tu catálogo">Escribe al menos 2 letras: canales, películas y series a la vez.</EmptyState>}
      {res && !res.live.length && !res.movies.length && !res.series.length && <EmptyState icon={Search} title={`Sin resultados para “${q}”`} />}
      {res && res.live.length > 0 && (
        <section className="px-2 pt-4 md:px-4">
          <h2 className="px-2 pb-1 text-sm font-semibold text-muted-foreground">Canales ({res.live.length})</h2>
          <div className="grid gap-0.5 xl:grid-cols-2">
            {res.live.map((c) => <ChannelRow key={c.key} item={c} onPlay={(i) => play(i, res.live)} />)}
          </div>
        </section>
      )}
      {res && [...res.movies, ...res.series].length > 0 && (
        <section className="px-2.5 pt-5 md:px-4">
          <h2 className="px-2 pb-1 text-sm font-semibold text-muted-foreground">Películas y series ({res.movies.length + res.series.length})</h2>
          <div className="vod-grid grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-1 sm:grid-cols-[repeat(auto-fill,minmax(160px,1fr))]">
            {[...res.movies, ...res.series].map((i) => <PosterCard key={i.key} item={i} onOpen={setOpen} />)}
          </div>
        </section>
      )}
      {open && <DetailSheet item={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
