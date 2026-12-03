import { memo, useState } from "react";
import { Film, Play, Star, Tv } from "lucide-react";
import { cn } from "@/lib/utils";
import type { EpgProgram, MediaItem } from "@/lib/types";
import { fmtTime } from "@/lib/epg";
import { prewarm } from "@/lib/net";

export function Poster({ src, title, className, icon: Icon = Film }: { src?: string; title: string; className?: string; icon?: React.ComponentType<{ className?: string }> }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div className={cn("flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#0b57d0]/25 via-muted to-muted p-3 text-center", className)}>
        <Icon className="size-7 text-primary/70" />
        <span className="line-clamp-3 text-xs font-medium text-muted-foreground">{title}</span>
      </div>
    );
  }
  return <img src={src} alt={title} loading="lazy" fetchPriority="low" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={cn("object-cover", className)} />;
}

export const PosterCard = memo(function PosterCard({
  item,
  onOpen,
  fav,
  progress,
}: {
  item: MediaItem;
  onOpen: (i: MediaItem) => void;
  fav?: boolean;
  progress?: number;
}) {
  return (
    <button
      data-nav-key={item.key}
      onClick={() => onOpen(item)}
      className="group flex w-full flex-col gap-2 rounded-2xl p-1.5 text-left transition-colors hover:bg-hover focus-visible:bg-hover"
    >
      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-muted">
        <Poster src={item.poster} title={item.title} className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03] group-focus-visible:scale-[1.03]" />
        {fav && <Star className="absolute right-2 top-2 size-4 fill-[#fdd663] text-[#fdd663] drop-shadow" />}
        {item.rating && Number(item.rating) > 0 && (
          <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white">★ {Number(item.rating).toFixed(1)}</span>
        )}
        {progress != null && progress > 0 && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-black/50">
            <div className="h-full bg-primary" style={{ width: `${Math.min(100, progress)}%` }} />
          </div>
        )}
        <div className="absolute inset-0 grid place-items-center bg-black/0 opacity-0 transition group-hover:bg-black/30 group-hover:opacity-100 group-focus-visible:bg-black/30 group-focus-visible:opacity-100">
          <span className="grid size-12 place-items-center rounded-full bg-primary text-primary-foreground">
            <Play className="size-5 fill-current" />
          </span>
        </div>
      </div>
      <div className="px-1">
        <p className="line-clamp-2 text-sm font-medium leading-snug">{item.title}</p>
        {item.year && <p className="text-xs text-muted-foreground">{item.year}</p>}
      </div>
    </button>
  );
});

export const ChannelRow = memo(function ChannelRow({
  item,
  active,
  onPlay,
  now,
  next,
  fav,
  number,
}: {
  item: MediaItem;
  active?: boolean;
  onPlay: (i: MediaItem) => void;
  now?: EpgProgram;
  next?: EpgProgram;
  fav?: boolean;
  number?: number;
}) {
  const pct = now ? Math.max(0, Math.min(100, ((Date.now() - now.start) / (now.end - now.start)) * 100)) : 0;
  return (
    <button
      data-nav-key={item.key}
      data-nav-active={active || undefined}
      onClick={() => onPlay(item)}
      onFocus={() => prewarm(item.url, item.ua)}
      onMouseEnter={() => prewarm(item.url, item.ua)}
      className={cn(
        "flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors",
        active ? "bg-accent text-accent-foreground" : "hover:bg-hover focus-visible:bg-hover",
      )}
    >
      {number != null && <span className="w-8 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{number}</span>}
      <div className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-muted">
        <Poster src={item.poster} title="" icon={Tv} className="h-full w-full !object-contain p-1" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
          <span className="truncate">{item.title}</span>
          {fav && <Star className="size-3.5 shrink-0 fill-[#fdd663] text-[#fdd663]" />}
        </p>
        {now ? (
          <>
            <p className="truncate text-xs text-muted-foreground">
              {fmtTime(now.start)} {now.title}
            </p>
            <div className="mt-1 h-0.5 w-full max-w-56 overflow-hidden rounded-full bg-border">
              <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
            </div>
          </>
        ) : next ? (
          <p className="truncate text-xs text-muted-foreground">
            {fmtTime(next.start)} {next.title}
          </p>
        ) : (
          <p className="truncate text-xs text-muted-foreground/70">Sin guía</p>
        )}
      </div>
    </button>
  );
});

export function EmptyState({ icon: Icon, title, children }: { icon: React.ComponentType<{ className?: string }>; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-20 text-center">
      <div className="grid size-20 place-items-center rounded-full bg-accent/60">
        <Icon className="size-9 text-accent-foreground" />
      </div>
      <p className="text-lg font-semibold">{title}</p>
      {children && <div className="max-w-md text-sm text-muted-foreground">{children}</div>}
    </div>
  );
}

export function Chips({ items, value, onChange }: { items: Array<{ id: string; name: string; count?: number }>; value: string; onChange: (id: string) => void }) {
  return (
    <div className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:-mx-6 md:px-6">
      {items.map((c) => (
        <button
          key={c.id}
          onClick={() => onChange(c.id)}
          className={cn(
            "h-9 shrink-0 rounded-full border px-4 text-sm font-medium transition-colors",
            value === c.id ? "border-transparent bg-accent text-accent-foreground" : "border-border bg-transparent text-muted-foreground hover:bg-hover",
          )}
        >
          {c.name}
        </button>
      ))}
    </div>
  );
}
