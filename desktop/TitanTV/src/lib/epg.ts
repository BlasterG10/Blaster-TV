// Guía (EPG) en formato XMLTV. Para no agotar memoria en teléfonos/Fire TV sólo
// se conservan los programas de las próximas horas de cada canal.
import { httpFetch } from "./net";
import type { EpgProgram } from "./types";

export type EpgIndex = Map<string, EpgProgram[]>;

const cache = new Map<string, { at: number; index: EpgIndex }>();

function parseXmltvDate(s: string): number {
  // 20261128140000 +0100
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?/.exec(s.trim());
  if (!m) return NaN;
  const [, y, mo, d, h, mi, se = "00", tz] = m;
  let ms = Date.UTC(+y, +mo - 1, +d, +h, +mi, +se);
  if (tz) {
    const sign = tz[0] === "-" ? -1 : 1;
    ms -= sign * (Number(tz.slice(1, 3)) * 60 + Number(tz.slice(3, 5))) * 60000;
  }
  return ms;
}

const decode = (s: string) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();

export function parseXmltv(xml: string, hoursAhead = 12): EpgIndex {
  const now = Date.now();
  const limit = now + hoursAhead * 3600_000;
  const idx: EpgIndex = new Map();
  const re = /<programme\b([^>]*)>([\s\S]*?)<\/programme>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const attrs = m[1];
    const start = parseXmltvDate(/start="([^"]+)"/.exec(attrs)?.[1] ?? "");
    const end = parseXmltvDate(/stop="([^"]+)"/.exec(attrs)?.[1] ?? "");
    if (!(end > now) || start > limit) continue;
    const ch = /channel="([^"]+)"/.exec(attrs)?.[1];
    if (!ch) continue;
    const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/.exec(m[2])?.[1] ?? "");
    const desc = decode(/<desc[^>]*>([\s\S]*?)<\/desc>/.exec(m[2])?.[1] ?? "");
    const list = idx.get(ch.toLowerCase()) ?? [];
    list.push({ title, desc: desc || undefined, start, end });
    idx.set(ch.toLowerCase(), list);
  }
  for (const l of idx.values()) l.sort((a, b) => a.start - b.start);
  return idx;
}

export async function loadEpg(url: string): Promise<EpgIndex> {
  const c = cache.get(url);
  if (c && Date.now() - c.at < 3 * 3600_000) return c.index;
  const xml = await fetchXmltv(url);
  const index = parseXmltv(xml);
  cache.set(url, { at: Date.now(), index });
  return index;
}

export function nowNext(list?: EpgProgram[]): { now?: EpgProgram; next?: EpgProgram } {
  if (!list?.length) return {};
  const t = Date.now();
  const i = list.findIndex((p) => p.start <= t && p.end > t);
  if (i < 0) return { next: list.find((p) => p.start > t) };
  return { now: list[i], next: list[i + 1] };
}

export const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** Descarga la guía; si viene comprimida (.gz, como admitía Magis) la descomprime en el dispositivo. */
async function fetchXmltv(url: string): Promise<string> {
  const r = await httpFetch(url, { timeoutMs: 180000 });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const buf = new Uint8Array(await r.arrayBuffer());
  const gz = buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b;
  if (gz && "DecompressionStream" in window) {
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
    return await new Response(stream).text();
  }
  return new TextDecoder().decode(buf);
}
