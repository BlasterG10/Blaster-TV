// EPG corta de Xtream (get_short_epg) bajo demanda: con caché y concurrencia limitada para que el
// "AHORA" de la lista de canales aparezca enseguida sin esperar a la guía completa (XMLTV).
import { xtreamShortEpg } from "./xtream";
import { nowNext } from "./epg";
import { useApp } from "@/stores/app";
import type { EpgProgram, MediaItem, XtreamSource } from "./types";

const TTL = 5 * 60_000;
const MAX_PARALLEL = 4;
const cache = new Map<string, { at: number; progs: EpgProgram[] }>();
const inflight = new Map<string, Promise<EpgProgram[]>>();

interface Job {
  key: string;
  run: () => Promise<EpgProgram[]>;
  wanted: () => boolean;
  resolve: (p: EpgProgram[]) => void;
}
const queue: Job[] = [];
let active = 0;

const keyOf = (q: MediaItem) => `${q.sourceId}:${q.rawId}`;

function pump() {
  while (active < MAX_PARALLEL && queue.length) {
    // Lo último pedido (lo que se ve ahora) va primero; lo que ya no se ve se descarta.
    const job = queue.pop()!;
    if (!job.wanted()) {
      inflight.delete(job.key);
      job.resolve([]);
      continue;
    }
    active++;
    job
      .run()
      .then((progs) => {
        if (progs.length) cache.set(job.key, { at: Date.now(), progs });
        job.resolve(progs);
      })
      .catch(() => job.resolve([]))
      .finally(() => {
        active--;
        inflight.delete(job.key);
        pump();
      });
  }
}

function xtreamSourceOf(q: MediaItem): XtreamSource | null {
  if (q.type !== "live" || !q.rawId) return null;
  const src = useApp.getState().sources.find((s) => s.id === q.sourceId);
  return src?.kind === "xtream" ? (src as XtreamSource) : null;
}

/** Programas ya en caché (sin red). */
export function cachedShortEpg(q: MediaItem): EpgProgram[] | undefined {
  const c = cache.get(keyOf(q));
  return c && Date.now() - c.at < TTL && nowNext(c.progs).now ? c.progs : undefined;
}

/** Pide la EPG corta de un canal Xtream (cola de 4 en paralelo, caché de 5 min). */
export function fetchShortEpg(q: MediaItem, wanted: () => boolean = () => true): Promise<EpgProgram[]> {
  const hit = cachedShortEpg(q);
  if (hit) return Promise.resolve(hit);
  const src = xtreamSourceOf(q);
  if (!src) return Promise.resolve([]);
  const key = keyOf(q);
  const running = inflight.get(key);
  if (running) return running;
  const p = new Promise<EpgProgram[]>((resolve) => {
    queue.push({ key, run: () => xtreamShortEpg(src, q.rawId!), wanted, resolve });
  });
  inflight.set(key, p);
  pump();
  return p;
}
