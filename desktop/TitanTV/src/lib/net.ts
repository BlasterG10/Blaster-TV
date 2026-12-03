// Red de Titan TV: en la app (Tauri) todo pasa por el proxy local en Rust,
// que añade CORS y User-Agent de reproductor. En el navegador (npm run dev)
// se usa fetch directo.

export interface StreamOpts {
  ua?: string;
  ref?: string;
  raw?: boolean;
}

interface ProxyInfo {
  port: number;
  token: string;
}

let proxy: ProxyInfo | null = null;
let proxyPromise: Promise<ProxyInfo | null> | null = null;

export const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const isAndroid = (): boolean => /Android/i.test(navigator.userAgent);

export async function initNet(): Promise<void> {
  if (!isTauri()) return;
  if (!proxyPromise) {
    proxyPromise = import("@tauri-apps/api/core")
      .then(({ invoke }) => invoke<ProxyInfo>("proxy_info"))
      .then((p) => (proxy = p))
      .catch((e) => {
        console.error("[Titan] proxy no disponible", e);
        return null;
      });
  }
  await proxyPromise;
}

function b64url(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Devuelve la URL a través del proxy local (o la misma URL fuera de Tauri). */
export function proxify(url: string, opts?: StreamOpts): string {
  if (!proxy) return url;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return url;
  const clean: StreamOpts = {};
  if (opts?.ua) clean.ua = opts.ua;
  if (opts?.ref) clean.ref = opts.ref;
  if (opts?.raw) clean.raw = true;
  const o = Object.keys(clean).length ? b64url(JSON.stringify(clean)) : "-";
  return `http://127.0.0.1:${proxy.port}/${proxy.token}/${o}/${u.protocol.replace(":", "")}/${u.host}${u.pathname}${u.search}`;
}

export async function httpFetch(url: string, init?: RequestInit & { opts?: StreamOpts; timeoutMs?: number }): Promise<Response> {
  await initNet();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init?.timeoutMs ?? 30000);
  try {
    const res = await fetch(proxify(url, { raw: true, ...init?.opts }), { ...init, signal: ctrl.signal });
    return res;
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new Error("Tiempo de espera agotado");
    throw new Error(isTauri() ? "No se pudo conectar con el servidor" : "No se pudo conectar (en el navegador el servidor debe permitir CORS; usa la app)");
  } finally {
    clearTimeout(timer);
  }
}

export async function getJson<T>(url: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const r = await httpFetch(url, init);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as T;
}

export async function getText(url: string, init?: RequestInit & { timeoutMs?: number }): Promise<string> {
  const r = await httpFetch(url, { timeoutMs: 90000, ...init });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return await r.text();
}

/** Las imágenes no necesitan CORS para mostrarse; sólo se fuerza http→proxy en Android si hiciera falta. */
export const img = (url?: string): string | undefined => (url && url.trim() ? url : undefined);

const warmed = new Map<string, number>();
const WARM_TTL = 45_000; // el pool del proxy conserva las conexiones inactivas 60 s

/**
 * Abre por adelantado la conexión (DNS + TCP + TLS) con el servidor de un canal a través del
 * proxy local, para que al cambiar de canal el primer byte llegue antes. Una sola petición HEAD
 * a la raíz del servidor; se repite como mucho cada 45 s por servidor y nunca falla en voz alta.
 * Sólo en escritorio: en Android el reproductor nativo usa su propia red.
 */
export function prewarm(url?: string, ua?: string): void {
  if (!url) return;
  // Android / Fire TV (2.0.18): el reproductor nativo tiene su propio cliente HTTP compartido;
  // se le pide que deje abierta la conexión con el servidor del canal.
  if (isAndroid()) {
    try {
      (window as unknown as { TitanNative?: { prewarm?: (u: string, ua: string) => void } }).TitanNative?.prewarm?.(url, ua ?? "");
    } catch {
      /* puente no disponible */
    }
    return;
  }
  if (!isTauri()) return;
  let origin: string;
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return;
    origin = u.origin;
  } catch {
    return;
  }
  const last = warmed.get(origin);
  if (last && Date.now() - last < WARM_TTL) return;
  warmed.set(origin, Date.now());
  httpFetch(`${origin}/`, { method: "HEAD", timeoutMs: 4000 }).catch(() => {});
}
