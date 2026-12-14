// Paneles del reproductor portados de MagisWindowsNative:
//  - PlayerGuide  ← PlayerGuideWindow (lista de canales sobre el vídeo, filtro por grupo,
//                   escribir para buscar, "AHORA" con la guía, Enter reproduce)
//  - TrackMenu    ← selectores AUDIO / SUBTÍTULOS de PlayerControlsWindow
//  - GroupMenu    ← "Mis grupos" (asignar el canal a un grupo propio)
import { forwardRef, useEffect, useMemo, useRef, useState } from "react";
import { Check, FolderPlus, Search, Tv, X } from "lucide-react";
import { useApp } from "@/stores/app";
import { useEpg } from "@/stores/epg";
import { fmtTime, nowNext } from "@/lib/epg";
import { cachedShortEpg, fetchShortEpg } from "@/lib/shortEpg";
import { prewarm } from "@/lib/net";
import { hintPreload } from "@/lib/preload";
import { countGroups, makeGrouper, UNASSIGNED } from "@/lib/grouping";
import type { EpgProgram, MediaItem } from "@/lib/types";
import { cn, norm } from "@/lib/utils";
import { Poster } from "./Cards";

export const PlayerGuide = forwardRef<HTMLInputElement, { current: MediaItem; queue: MediaItem[]; onPick: (i: MediaItem, q: MediaItem[]) => void; onClose: () => void }>(
  function PlayerGuide({ current, queue, onPick, onClose }, searchRef) {
    const catalog = useApp((s) => s.catalog);
    const sources = useApp((s) => s.sources);
    const epgIndex = useEpg((s) => s.index);
    const epgStatus = useEpg((s) => s.status);
    const base = useMemo(() => (current.type === "live" ? catalog?.live ?? queue : queue), [catalog, current.type, queue]);
    const groupOf = useMemo(() => (catalog ? makeGrouper("category", catalog, sources, {}) : () => ""), [catalog, sources]);
    const groups = useMemo(() => countGroups(base, groupOf, false), [base, groupOf]);
    const [group, setGroup] = useState(() => (current.type === "live" ? groupOf(current) : ""));
    const [q, setQ] = useState("");
    const listRef = useRef<HTMLDivElement>(null);

    const shown = useMemo(() => {
      let l = group ? base.filter((i) => groupOf(i) === group) : base;
      const n = norm(q.trim());
      if (n) l = base.filter((i) => norm(i.title).includes(n));
      return l.slice(0, 400);
    }, [base, group, groupOf, q]);

    // "AHORA" de los canales visibles: mientras la guía completa no está lista (o no trae ese canal)
    // se pide la EPG corta de Xtream, 4 a la vez y sólo de lo que se ve en la lista.
    const [shortMap, setShortMap] = useState<Map<string, EpgProgram[]>>(() => new Map());
    const visible = useRef(new Set<string>());
    const pending = useRef(new Map<string, EpgProgram[]>());
    const flushTimer = useRef(0);
    const byKey = useRef(new Map<string, MediaItem>());
    byKey.current = new Map(shown.map((i) => [i.key, i]));
    const epgIndexRef = useRef(epgIndex);
    epgIndexRef.current = epgIndex;
    const [observer, setObserver] = useState<IntersectionObserver | null>(null);
    useEffect(() => {
      if (typeof IntersectionObserver === "undefined") return;
      const io = new IntersectionObserver(
        (entries) => {
          for (const en of entries) {
            const key = (en.target as HTMLElement).dataset.key;
            if (!key) continue;
            if (!en.isIntersecting) {
              visible.current.delete(key);
              continue;
            }
            visible.current.add(key);
            const it = byKey.current.get(key);
            if (!it || it.type !== "live" || !it.rawId) continue;
            if (it.epgId && epgIndexRef.current?.get(it.epgId.toLowerCase())?.length) continue;
            const hit = cachedShortEpg(it);
            // Los resultados se agrupan (cada 400 ms como máximo) para no repintar toda la lista por cada canal.
            const put = (progs: EpgProgram[]) => {
              if (!progs.length) return;
              pending.current.set(key, progs);
              if (flushTimer.current) return;
              flushTimer.current = window.setTimeout(() => {
                flushTimer.current = 0;
                const batch = pending.current;
                pending.current = new Map();
                setShortMap((m) => {
                  const next = new Map(m);
                  for (const [k, v] of batch) if (!next.has(k)) next.set(k, v);
                  return next.size === m.size ? m : next;
                });
              }, 400);
            };
            if (hit) put(hit);
            else fetchShortEpg(it, () => visible.current.has(key)).then(put);
          }
        },
        { root: listRef.current, rootMargin: "120px 0px" },
      );
      setObserver(io);
      return () => {
        io.disconnect();
        window.clearTimeout(flushTimer.current);
      };
    }, []);

    // Si el catálogo aún no está cargado, se carga ahora (mientras tanto la lista usa la cola actual).
    useEffect(() => {
      const st = useApp.getState();
      if (!st.catalog && current.type === "live") st.loadCatalog().catch(() => {});
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    useEffect(() => {
      prewarm(current.url);
    }, [current.url]);

    // Al abrir, el foco va al canal que se está viendo.
    useEffect(() => {
      const el = listRef.current?.querySelector<HTMLElement>('[data-current="true"]') ?? listRef.current?.querySelector<HTMLElement>("button");
      el?.focus();
      el?.scrollIntoView({ block: "center" });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
      <div data-nav-layer className="absolute inset-y-0 left-0 z-20 flex w-[min(430px,92vw)] flex-col bg-black/85 text-white backdrop-blur-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 pb-2 pt-[max(var(--safe-top),16px)]">
          <p className="flex-1 text-sm font-bold tracking-wider">
            GUÍA <span className="font-normal text-white/50"> · canales y contenido</span>
          </p>
          {epgStatus === "loading" && <span className="animate-pulse text-xs text-white/50">Cargando guía…</span>}
          <button aria-label="Cerrar guía" onClick={onClose} className="grid size-10 place-items-center rounded-full hover:bg-white/15">
            <X className="size-5" />
          </button>
        </div>
        <div className="space-y-2 px-4 pb-2">
          {groups.length > 1 && (
            <select value={group} onChange={(e) => setGroup(e.target.value)} className="h-10 w-full rounded-xl bg-white/10 px-3 text-sm outline-none [color-scheme:dark]">
              <option value="">Todos</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          )}
          <div className="flex h-10 items-center gap-2 rounded-xl bg-white/10 px-3">
            <Search className="size-4 text-white/50" />
            <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar canal, película o serie…" className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-white/40" />
          </div>
        </div>
        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {shown.map((i) => {
            const full = i.epgId ? epgIndex?.get(i.epgId.toLowerCase()) : undefined;
            const { now } = nowNext(full?.length ? full : shortMap.get(i.key));
            const isCur = i.key === current.key;
            return (
              <button
                key={i.key}
                data-key={i.key}
                ref={(el) => {
                  if (!el || !observer) return;
                  observer.observe(el);
                  return () => {
                    observer.unobserve(el);
                    visible.current.delete(i.key);
                  };
                }}
                onFocus={() => (prewarm(i.url), hintPreload(i))}
                onMouseEnter={() => prewarm(i.url)}
                data-current={isCur}
                onClick={() => onPick(i, shown.filter((x) => x.type !== "series"))}
                className={cn("flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-white/10 focus-visible:bg-white/15", isCur && "bg-[#a8c7fa]/20")}
              >
                <div className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-white/10">
                  <Poster src={i.poster} title="" icon={Tv} className="h-full w-full !object-contain p-0.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className={cn("truncate text-sm font-medium", isCur && "text-[#a8c7fa]")}>
                    {isCur && "▶ "}
                    {i.title}
                  </p>
                  {now ? (
                    <p className="truncate text-xs text-white/55">
                      <span className="mr-1 font-semibold text-[#a8c7fa]">AHORA</span>
                      {fmtTime(now.start)} {now.title}
                    </p>
                  ) : i.type === "episode" ? (
                    <p className="text-xs text-white/50">T{i.season} · E{i.episode}</p>
                  ) : null}
                </div>
              </button>
            );
          })}
          {!shown.length && <p className="p-6 text-center text-sm text-white/50">Sin resultados</p>}
        </div>
        <p className="border-t border-white/10 px-4 py-2 text-center text-[11px] text-white/40">
          ↑↓ navegar · OK seleccionar · Guide/Menú abrir · Atrás cerrar
        </p>
      </div>
    );
  },
);

import type { TrackOption } from "@/lib/tracks";
export type { TrackOption };

export function TrackMenu({
  audio,
  audioSel,
  onAudio,
  subs,
  subSel,
  onSub,
  onClose,
}: {
  audio: TrackOption[];
  audioSel: number;
  onAudio: (id: number) => void;
  subs: TrackOption[];
  subSel: number;
  onSub: (id: number) => void;
  onClose: () => void;
}) {
  const Row = ({ label, detail, sel, onClick, autoFocus }: { label: string; detail?: string; sel: boolean; onClick: () => void; autoFocus?: boolean }) => (
    <button autoFocus={autoFocus} onClick={onClick} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm hover:bg-white/10 focus-visible:bg-white/15">
      <Check className={cn("size-4 shrink-0", sel ? "text-[#a8c7fa]" : "opacity-0")} />
      <span className="min-w-0">
        <span className={cn("block truncate", sel && "font-semibold")}>{label}</span>
        {detail && <span className="block truncate text-xs text-white/50">{detail}</span>}
      </span>
    </button>
  );
  return (
    <Popover onClose={onClose} className="right-4 bottom-28 max-h-[70vh] w-80 overflow-y-auto">
      <p className="px-3 pb-1 pt-2 text-xs font-bold tracking-wider text-white/50">AUDIO</p>
      {audio.length ? (
        audio.map((t, i) => <Row key={t.id} autoFocus={t.id === audioSel || (audioSel < 0 && i === 0)} label={t.name} detail={t.detail} sel={t.id === audioSel} onClick={() => onAudio(t.id)} />)
      ) : (
        <p className="px-3 py-2 text-sm text-white/50">Este contenido trae un solo audio</p>
      )}
      <p className="px-3 pb-1 pt-3 text-xs font-bold tracking-wider text-white/50">SUBTÍTULOS</p>
      <Row autoFocus={!audio.length} label="Desactivados" detail="Sin subtítulos" sel={subSel === -1} onClick={() => onSub(-1)} />
      {subs.map((t) => (
        <Row key={t.id} label={t.name} detail={t.detail} sel={t.id === subSel} onClick={() => onSub(t.id)} />
      ))}
      {!subs.length && <p className="px-3 py-2 text-sm text-white/50">Este contenido no trae subtítulos</p>}
    </Popover>
  );
}

export function GroupMenu({ item, onClose }: { item: MediaItem; onClose: () => void }) {
  const groups = useApp((s) => s.customGroups);
  const createGroup = useApp((s) => s.createGroup);
  const assignGroup = useApp((s) => s.assignGroup);
  const [name, setName] = useState("");
  const cur = groups.assign[item.key];
  return (
    <Popover onClose={onClose} className="right-4 top-20 w-72">
      <p className="px-3 pb-1 pt-2 text-xs font-bold tracking-wider text-white/50">MIS GRUPOS</p>
      {[UNASSIGNED, ...groups.names].map((g) => {
        const sel = g === UNASSIGNED ? !cur : cur === g;
        return (
          <button
            key={g}
            onClick={() => {
              assignGroup(item.key, g === UNASSIGNED ? null : g);
              onClose();
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm hover:bg-white/10 focus-visible:bg-white/15"
          >
            <Check className={cn("size-4 shrink-0", sel ? "text-[#a8c7fa]" : "opacity-0")} />
            <span className="truncate">{g}</span>
          </button>
        );
      })}
      <form
        className="flex gap-2 p-2"
        onSubmit={(e) => {
          e.preventDefault();
          const n = name.trim();
          if (!n) return;
          createGroup(n);
          assignGroup(item.key, n);
          onClose();
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nuevo grupo" className="h-10 min-w-0 flex-1 rounded-xl bg-white/10 px-3 text-sm outline-none placeholder:text-white/40" />
        <button type="submit" aria-label="Crear y asignar" className="grid size-10 place-items-center rounded-xl bg-[#a8c7fa] text-[#003258]">
          <FolderPlus className="size-4" />
        </button>
      </form>
    </Popover>
  );
}

function Popover({ children, onClose, className }: { children: React.ReactNode; onClose: () => void; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("button")?.focus();
  }, []);
  return (
    <>
      <div className="absolute inset-0 z-20" onClick={onClose} />
      <div ref={ref} data-nav-layer className={cn("absolute z-30 max-h-[70vh] overflow-y-auto rounded-2xl bg-[#141518]/95 p-1 text-white shadow-2xl backdrop-blur-xl", className)}>
        {children}
      </div>
    </>
  );
}
