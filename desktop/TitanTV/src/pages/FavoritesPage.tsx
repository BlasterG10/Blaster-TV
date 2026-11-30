import { useState } from "react";
import { Heart } from "lucide-react";
import { inScope, useApp } from "@/stores/app";
import { PageHeader } from "@/components/layout/AppLayout";
import { ChannelRow, EmptyState, PosterCard } from "@/components/media/Cards";
import { DetailSheet } from "@/components/media/DetailSheet";
import type { MediaItem } from "@/lib/types";

export default function FavoritesPage() {
  const favorites = useApp((s) => s.favorites);
  const sourceId = useApp((s) => s.activeSourceId);
  const play = useApp((s) => s.play);
  const [open, setOpen] = useState<MediaItem | null>(null);
  const mine = favorites.filter((f) => inScope(sourceId, f.sourceId));
  const live = mine.filter((f) => f.type === "live");
  const vod = mine.filter((f) => f.type !== "live");

  if (!mine.length) {
    return (
      <EmptyState icon={Heart} title="Sin favoritos todavía">
        Marca la estrella en un canal, película o serie para tenerlo siempre a mano.
      </EmptyState>
    );
  }
  return (
    <div className="pb-6">
      <PageHeader title="Favoritos" subtitle={`${mine.length} guardados en esta fuente`} />
      {live.length > 0 && (
        <section className="px-2 md:px-4">
          <h2 className="px-2 pb-1 pt-2 text-sm font-semibold text-muted-foreground">Canales</h2>
          <div className="grid gap-0.5 xl:grid-cols-2">
            {live.map((c) => (
              <ChannelRow key={c.key} item={c} fav onPlay={(i) => play(i, live)} />
            ))}
          </div>
        </section>
      )}
      {vod.length > 0 && (
        <section className="px-2.5 md:px-4">
          <h2 className="px-2 pb-1 pt-5 text-sm font-semibold text-muted-foreground">Películas y series</h2>
          <div className="vod-grid grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-1 sm:grid-cols-[repeat(auto-fill,minmax(160px,1fr))]">
            {vod.map((i) => (
              <PosterCard key={i.key} item={i} fav onOpen={setOpen} />
            ))}
          </div>
        </section>
      )}
      {open && <DetailSheet item={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
