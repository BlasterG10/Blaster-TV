// Web Worker: descomprime y procesa la guía XMLTV fuera del hilo principal para que abrir la
// guía durante la reproducción no provoque tirones en el vídeo.
import { xmltvToEntries } from "./epgParse";

const ctx = self as unknown as { onmessage: ((e: MessageEvent<{ buf: ArrayBuffer; hours: number }>) => void) | null; postMessage(m: unknown): void };

ctx.onmessage = async (e) => {
  try {
    const entries = await xmltvToEntries(e.data.buf, e.data.hours, false);
    ctx.postMessage({ entries });
  } catch (err) {
    ctx.postMessage({ error: String(err) });
  }
};
