// Actualizador integrado de Titan TV.
//
//  · Consulta las versiones publicadas en GitHub (API pública sin autenticación) al arrancar y
//    cada 6 h, con ETag (las respuestas 304 no gastan el límite de 60 peticiones/hora) y sin
//    mostrar nunca un error si falla la red.
//  · Sólo se consideran las etiquetas `titan-tv-v*` (el repositorio puede contener otros proyectos).
//  · Compara versiones semver con la instalada (`__APP_VERSION__`, de package.json).
//  · Windows: descarga el instalador NSIS dentro de la app (con progreso), lo ejecuta en silencio
//    (/S /UPDATE /R: conserva los datos y reabre Titan TV al terminar) y cierra la app.
//  · Android/Fire TV: descarga el APK dentro de la app (con progreso) y lo instala con una sesión
//    de PackageInstaller (puente nativo TitanNative). Android pide una confirmación del sistema.
//  · Abrir el enlace en el navegador sólo queda como último recurso si algo falla.
import { isAndroid, isTauri } from "./net";

const REPO = "BlasterG10/Blaster-TV";
const API = `https://api.github.com/repos/${REPO}/releases?per_page=20`;
const TAG_PREFIX = "titan-tv-v";
const K_ETAG = "titan.upd.etag";
const K_BODY = "titan.upd.body";
const K_BLOCK = "titan.upd.blockedUntil";
const K_SEEN = "titan.upd.lastCheck";
export const CHECK_EVERY_MS = 6 * 3600_000;

export const installedVersion = (): string => (typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0");

export interface UpdateInfo {
  version: string;
  tag: string;
  pageUrl: string;
  assetUrl: string;
  assetName: string;
  assetSize: number;
  notes?: string;
}

interface GhAsset {
  name: string;
  size: number;
  browser_download_url: string;
}
interface GhRelease {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  html_url: string;
  body?: string;
  assets: GhAsset[];
}

/** Partes numéricas de "2.0.17" / "v2.0.17-beta.1" (el sufijo de prelanzamiento se ignora). */
export function parseVersion(v: string): number[] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** >0 si a es más nueva que b. */
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

type Platform = "windows" | "android" | null;
export function updatePlatform(): Platform {
  if (isAndroid()) return typeof (window as unknown as { TitanNative?: { updateStart?: unknown } }).TitanNative?.updateStart === "function" ? "android" : null;
  if (isTauri() && /Windows/i.test(navigator.userAgent)) return "windows";
  return null;
}

export function pickAsset(assets: GhAsset[], platform: Exclude<Platform, null>): GhAsset | undefined {
  if (platform === "android") {
    const apks = assets.filter((a) => /\.apk$/i.test(a.name));
    return apks.find((a) => /universal/i.test(a.name)) ?? apks[0];
  }
  const exes = assets.filter((a) => /\.exe$/i.test(a.name));
  return exes.find((a) => /setup/i.test(a.name)) ?? exes.find((a) => /x64/i.test(a.name)) ?? exes[0];
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function fetchReleases(): Promise<GhRelease[] | null> {
  const blocked = Number(localStorage.getItem(K_BLOCK) || 0);
  if (blocked > Date.now()) return readJson<GhRelease[]>(K_BODY); // límite de la API: usar lo guardado
  const etag = localStorage.getItem(K_ETAG);
  const cached = readJson<GhRelease[]>(K_BODY);
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(API, {
      signal: ctrl.signal,
      headers: { Accept: "application/vnd.github+json", ...(etag && cached ? { "If-None-Match": etag } : {}) },
    });
    const remaining = r.headers.get("x-ratelimit-remaining");
    if ((r.status === 403 || r.status === 429) && (remaining === "0" || r.status === 429)) {
      const reset = Number(r.headers.get("x-ratelimit-reset") || 0) * 1000;
      localStorage.setItem(K_BLOCK, String(reset > Date.now() ? reset : Date.now() + 3600_000));
      return cached;
    }
    if (r.status === 304) return cached;
    if (!r.ok) return cached;
    const data = (await r.json()) as GhRelease[];
    const slim = data.map((x) => ({
      tag_name: x.tag_name,
      draft: x.draft,
      prerelease: x.prerelease,
      html_url: x.html_url,
      body: (x.body ?? "").slice(0, 1500),
      assets: (x.assets ?? []).map((a) => ({ name: a.name, size: a.size, browser_download_url: a.browser_download_url })),
    }));
    try {
      const tag = r.headers.get("etag");
      if (tag) localStorage.setItem(K_ETAG, tag);
      localStorage.setItem(K_BODY, JSON.stringify(slim));
    } catch {
      /* sin almacenamiento */
    }
    return slim;
  } catch {
    return cached;
  } finally {
    window.clearTimeout(timer);
  }
}

/** Última versión de Titan TV más nueva que la instalada y con instalador para esta plataforma. */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
  const platform = updatePlatform();
  if (!platform) return null;
  try {
    localStorage.setItem(K_SEEN, String(Date.now()));
  } catch {
    /* sin almacenamiento */
  }
  const releases = await fetchReleases();
  if (!releases) return null;
  const current = installedVersion();
  let best: { rel: GhRelease; asset: GhAsset } | null = null;
  for (const rel of releases) {
    if (rel.draft || rel.prerelease || !rel.tag_name.startsWith(TAG_PREFIX)) continue;
    const ver = rel.tag_name.slice(TAG_PREFIX.length);
    if (compareVersions(ver, current) <= 0) continue;
    const asset = pickAsset(rel.assets ?? [], platform);
    if (!asset) continue;
    if (!best || compareVersions(ver, best.rel.tag_name.slice(TAG_PREFIX.length)) > 0) best = { rel, asset };
  }
  if (!best) return null;
  return {
    version: best.rel.tag_name.slice(TAG_PREFIX.length),
    tag: best.rel.tag_name,
    pageUrl: best.rel.html_url,
    assetUrl: best.asset.browser_download_url,
    assetName: best.asset.name,
    assetSize: best.asset.size,
    notes: best.rel.body || undefined,
  };
}

export type UpdateEvent =
  | { state: "downloading"; done: number; total: number }
  | { state: "installing" }
  | { state: "confirm" } // Android: el sistema muestra su diálogo de instalación
  | { state: "permission" } // Android: falta «Instalar apps desconocidas»
  | { state: "error"; message: string };

/**
 * Descarga e instala la actualización dentro de la app. Llama a `on` con el progreso.
 * Devuelve cuando el instalador ya está en marcha (Windows cierra la app justo después).
 */
export async function runUpdate(info: UpdateInfo, on: (e: UpdateEvent) => void): Promise<void> {
  const platform = updatePlatform();
  if (platform === "windows") return runWindows(info, on);
  if (platform === "android") return runAndroid(info, on);
  throw new Error("Esta plataforma no admite la actualización integrada");
}

async function runWindows(info: UpdateInfo, on: (e: UpdateEvent) => void): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const un = await listen<{ done: number; total: number }>("update-progress", (e) => on({ state: "downloading", done: e.payload.done, total: e.payload.total || info.assetSize }));
  try {
    on({ state: "downloading", done: 0, total: info.assetSize });
    const path = await invoke<string>("update_download", { url: info.assetUrl, name: info.assetName, size: info.assetSize });
    on({ state: "installing" });
    await invoke("update_install", { path });
  } finally {
    un();
  }
}

interface TitanUpdateApi {
  updateStart(url: string, size: number): boolean;
  updateCancel?(): void;
  openUrl?(url: string): void;
}
type UpdWindow = Window & { TitanNative?: TitanUpdateApi; __titanUpd?: (json: string) => void };

function runAndroid(info: UpdateInfo, on: (e: UpdateEvent) => void): Promise<void> {
  const w = window as UpdWindow;
  return new Promise<void>((resolve, reject) => {
    w.__titanUpd = (json: string) => {
      let e: UpdateEvent;
      try {
        e = JSON.parse(json) as UpdateEvent;
      } catch {
        return;
      }
      on(e);
      if (e.state === "error") {
        w.__titanUpd = undefined;
        reject(new Error(e.message));
      } else if (e.state === "confirm" || e.state === "permission") {
        resolve();
      }
    };
    let ok = false;
    try {
      ok = !!w.TitanNative?.updateStart(info.assetUrl, info.assetSize);
    } catch {
      ok = false;
    }
    if (!ok) {
      w.__titanUpd = undefined;
      reject(new Error("No se pudo iniciar la descarga"));
    }
  });
}

/** Último recurso si la actualización integrada falla: abre la página de la versión. */
export async function openFallback(info: UpdateInfo): Promise<void> {
  const url = info.pageUrl || info.assetUrl;
  try {
    if (isAndroid()) {
      const n = (window as UpdWindow).TitanNative;
      if (n?.openUrl) return n.openUrl(url);
    } else if (isTauri()) {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("update_open", { url });
      return;
    }
  } catch {
    /* se intenta window.open */
  }
  window.open(url, "_blank", "noopener");
}

export const lastCheckAt = (): number => Number(localStorage.getItem(K_SEEN) || 0);
