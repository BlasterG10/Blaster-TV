// Procesado puro del XMLTV (sin red ni estado): lo usan el Web Worker (epg.worker.ts) y, si el
// Worker no estuviera disponible, el hilo principal procesando por trozos para no bloquear el vídeo.
import type { EpgProgram } from "./types";

export type EpgIndex = Map<string, EpgProgram[]>;
export type EpgEntries = Array<[string, EpgProgram[]]>;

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

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

/** Procesa el XML; con `yielding` cede el hilo cada ~10 ms (para el hilo principal). */
export async function parseXmltvAsync(xml: string, hoursAhead = 12, yielding = false): Promise<EpgIndex> {
  const now = Date.now();
  const limit = now + hoursAhead * 3600_000;
  const idx: EpgIndex = new Map();
  const re = /<programme\b([^>]*)>([\s\S]*?)<\/programme>/g;
  let m: RegExpExecArray | null;
  let t0 = performance.now();
  while ((m = re.exec(xml))) {
    if (yielding && performance.now() - t0 > 10) {
      await tick();
      t0 = performance.now();
    }
    const attrs = m[1];
    const start = parseXmltvDate(/start="([^"]+)"/.exec(attrs)?.[1] ?? "");
    const end = parseXmltvDate(/stop="([^"]+)"/.exec(attrs)?.[1] ?? "");
    if (!(end > now) || start > limit) continue;
    const ch = /channel="([^"]+)"/.exec(attrs)?.[1];
    if (!ch) continue;
    const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/.exec(m[2])?.[1] ?? "");
    const desc = decode(/<desc[^>]*>([\s\S]*?)<\/desc>/.exec(m[2])?.[1] ?? "");
    const key = ch.toLowerCase();
    const list = idx.get(key) ?? [];
    list.push({ title, desc: desc || undefined, start, end });
    idx.set(key, list);
  }
  for (const l of idx.values()) l.sort((a, b) => a.start - b.start);
  return idx;
}

/** Bytes del XMLTV (opcionalmente .gz) → programas por canal. */
export async function xmltvToEntries(buf: ArrayBuffer, hoursAhead: number, yielding: boolean): Promise<EpgEntries> {
  const bytes = new Uint8Array(buf);
  const gz = bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  let xml: string;
  if (gz && typeof DecompressionStream !== "undefined") {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    xml = await new Response(stream).text();
  } else {
    xml = new TextDecoder().decode(bytes);
  }
  return [...(await parseXmltvAsync(xml, hoursAhead, yielding))];
}
