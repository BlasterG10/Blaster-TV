// Guía (EPG) en formato XMLTV. Para no agotar memoria en teléfonos/Fire TV sólo
// se conservan los programas de las próximas horas de cada canal.
// El procesado se hace en un Web Worker (sin bloquear el vídeo) y el resultado se guarda en
// IndexedDB (clave "epg:<hash de la URL>") para que las siguientes aperturas sean instantáneas.
import { httpFetch } from "./net";
import { idbGet, idbSet } from "./idb";
import type { EpgProgram } from "./types";
import { parseXmltvAsync, xmltvToEntries, type EpgEntries, type EpgIndex } from "./epgParse";

export type { EpgIndex };

const EPG_TTL = 3 * 3600_000;
const HOURS_AHEAD = 12;
const cache = new Map<string, { at: number; index: EpgIndex }>();
const inflight = new Map<string, Promise<EpgIndex>>();

/** Versión síncrona de siempre (la usan pruebas/otros módulos); el flujo normal usa el Worker. */
export const parseXmltv = (xml: string, hoursAhead = HOURS_AHEAD): Promise<EpgIndex> => parseXmltvAsync(xml, hoursAhead, true);

// La URL de la guía puede llevar usuario y contraseña: en IndexedDB sólo se usa su hash.
function urlKey(url: string): string {
  let h = 5381;
  for (let i = 0; i < url.length; i++) h = ((h << 5) + h + url.charCodeAt(i)) | 0;
  return `epg:${(h >>> 0).toString(36)}:${url.length}`;
}

interface StoredEpg {
  at: number;
  entries: EpgEntries;
}

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const r = await httpFetch(url, { timeoutMs: 180000 });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return await r.arrayBuffer();
}

function parseInWorker(buf: ArrayBuffer): Promise<EpgEntries> {
  return new Promise((resolve, reject) => {
    let w: Worker;
    try {
      w = new Worker(new URL("./epg.worker.ts", import.meta.url), { type: "module" });
    } catch (e) {
      reject(e);
      return;
    }
    w.onmessage = (ev: MessageEvent<{ entries?: EpgEntries; error?: string }>) => {
      w.terminate();
      if (ev.data.entries) resolve(ev.data.entries);
      else reject(new Error(ev.data.error || "No se pudo procesar la guía"));
    };
    w.onerror = () => {
      w.terminate();
      reject(new Error("worker"));
    };
    w.postMessage({ buf, hours: HOURS_AHEAD }, [buf]);
  });
}

async function download(url: string): Promise<EpgIndex> {
  let entries: EpgEntries;
  try {
    entries = await parseInWorker(await fetchBytes(url));
  } catch {
    // Sin Worker (o falló): se vuelve a bajar y se procesa en el hilo principal cediendo cada ~10 ms.
    entries = await xmltvToEntries(await fetchBytes(url), HOURS_AHEAD, true);
  }
  const index: EpgIndex = new Map(entries);
  const at = Date.now();
  cache.set(url, { at, index });
  idbSet(urlKey(url), { at, entries } satisfies StoredEpg).catch(() => {});
  return index;
}

export async function loadEpg(url: string): Promise<EpgIndex> {
  const c = cache.get(url);
  if (c && Date.now() - c.at < EPG_TTL) return c.index;
  const running = inflight.get(url);
  if (running) return running;
  const p = (async () => {
    const stored = await idbGet<StoredEpg>(urlKey(url)).catch(() => undefined);
    if (stored && Date.now() - stored.at < EPG_TTL) {
      const index: EpgIndex = new Map(stored.entries);
      cache.set(url, { at: stored.at, index });
      return index;
    }
    return download(url);
  })().finally(() => inflight.delete(url));
  inflight.set(url, p);
  return p;
}

export function nowNext(list?: EpgProgram[]): { now?: EpgProgram; next?: EpgProgram } {
  if (!list?.length) return {};
  const t = Date.now();
  const i = list.findIndex((p) => p.start <= t && p.end > t);
  if (i < 0) return { next: list.find((p) => p.start > t) };
  return { now: list[i], next: list[i + 1] };
}

export const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
