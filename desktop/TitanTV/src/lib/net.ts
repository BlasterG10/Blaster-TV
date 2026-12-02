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
