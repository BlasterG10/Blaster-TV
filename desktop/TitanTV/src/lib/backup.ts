// Copia de seguridad de Titan TV: cuentas (fuentes), favoritos, grupos y ajustes.
//
// Seguridad:
//  - El código va CIFRADO con AES-256-GCM. La clave sale del PIN del usuario con PBKDF2-SHA256
//    (310 000 iteraciones, sal aleatoria de 16 bytes), así que el código por sí solo no revela
//    servidores, usuarios ni contraseñas. GCM además detecta cualquier modificación del código.
//  - Al restaurar, todo se valida campo por campo (tipos, longitudes, sólo http/https) y se
//    descarta lo que no encaje: un código manipulado no puede meter datos raros en la app.
import type { JellyfinSource, M3uSource, MediaItem, Source, XtreamSource } from "./types";

export const BACKUP_PREFIX = "TITAN1:";
const ITERATIONS = 310_000;
const MAX_CODE = 2 * 1024 * 1024; // 2 MB

export interface BackupData {
  v: 1;
  createdAt: number;
  sources: Source[];
  favorites: MediaItem[];
  customGroups?: { names: string[]; assign: Record<string, string> };
  settings?: { omdbKey?: string; theme?: "dark" | "light"; autoplayNext?: boolean };
}

// ── Codificación ──────────────────────────────────────────────────────────────
const b64url = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64url = (s: string) => {
  const t = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(t + "=".repeat((4 - (t.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

async function deriveKey(pin: string, salt: Uint8Array): Promise<CryptoKey> {
  if (!crypto?.subtle) throw new Error("Este equipo no permite cifrar (WebCrypto no disponible)");
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin.normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: salt as BufferSource, iterations: ITERATIONS, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
}

export function checkPin(pin: string): string | null {
  if (pin.length < 4) return "El PIN debe tener al menos 4 caracteres";
  if (pin.length > 64) return "El PIN es demasiado largo";
  return null;
}

/** Cifra la copia con el PIN y devuelve el código "TITAN1:…". */
export async function encryptBackup(data: BackupData, pin: string): Promise<string> {
  const bad = checkPin(pin);
  if (bad) throw new Error(bad);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pin, salt);
  const plain = new TextEncoder().encode(JSON.stringify(data));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
  const out = new Uint8Array(salt.length + iv.length + ct.length);
  out.set(salt, 0);
  out.set(iv, salt.length);
  out.set(ct, salt.length + iv.length);
  return BACKUP_PREFIX + b64url(out);
}

/** Descifra y valida un código. Lanza un error claro si el PIN no es correcto o el código está dañado. */
export async function decryptBackup(code: string, pin: string): Promise<BackupData> {
  const clean = code.replace(/\s+/g, "");
  if (clean.length > MAX_CODE) throw new Error("El código es demasiado grande");
  if (!clean.startsWith(BACKUP_PREFIX)) throw new Error("No es un código de copia de Titan TV (debe empezar por TITAN1:)");
  let raw: Uint8Array;
  try {
    raw = fromB64url(clean.slice(BACKUP_PREFIX.length));
  } catch {
    throw new Error("El código está incompleto o dañado");
  }
  if (raw.length < 16 + 12 + 17) throw new Error("El código está incompleto o dañado");
  const key = await deriveKey(pin, raw.subarray(0, 16));
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.subarray(16, 28) as BufferSource }, key, raw.subarray(28) as BufferSource);
  } catch {
    throw new Error("PIN incorrecto o código modificado");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new Error("El contenido de la copia no es válido");
  }
  return sanitizeBackup(parsed);
}

// ── Validación estricta ───────────────────────────────────────────────────────
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const str = (x: unknown, max = 2048): string | undefined => (typeof x === "string" && x.length <= max ? x : undefined);
const httpUrl = (x: unknown): string | undefined => {
  const s = str(x)?.trim();
  if (!s) return undefined;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? s : undefined;
  } catch {
    return undefined;
  }
};
const safeId = (x: unknown) => {
  const s = str(x, 64);
  return s && /^[A-Za-z0-9_-]+$/.test(s) ? s : undefined;
};

export function sanitizeSource(x: unknown): Source | null {
  if (!isObj(x)) return null;
  const id = safeId(x.id) ?? Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  const name = (str(x.name, 120) ?? "").trim() || "Fuente";
  const createdAt = typeof x.createdAt === "number" && isFinite(x.createdAt) ? x.createdAt : Date.now();
  if (x.kind === "xtream") {
    const server = httpUrl(x.server);
    const username = str(x.username, 256);
    if (!server || !username) return null;
    const s: XtreamSource = { id, name, createdAt, kind: "xtream", server, username, password: str(x.password, 256) ?? "", liveFormat: x.liveFormat === "ts" ? "ts" : "m3u8" };
    return s;
  }
  if (x.kind === "m3u") {
    const url = httpUrl(x.url);
    if (!url) return null; // las listas cargadas desde archivo no viajan en la copia
    const s: M3uSource = { id, name, createdAt, kind: "m3u", url, epgUrl: httpUrl(x.epgUrl) };
    return s;
  }
  if (x.kind === "jellyfin") {
    const server = httpUrl(x.server);
    const username = str(x.username, 256);
    if (!server || !username) return null;
    const s: JellyfinSource = { id, name, createdAt, kind: "jellyfin", server, username };
    return s;
  }
  return null;
}

function sanitizeItem(x: unknown): MediaItem | null {
  if (!isObj(x)) return null;
  const key = str(x.key, 512);
  const sourceId = safeId(x.sourceId);
  const type = x.type;
  const title = str(x.title, 512);
  if (!key || !sourceId || !title || !["live", "movie", "series", "episode"].includes(type as string)) return null;
  const it: MediaItem = { key, sourceId, type: type as MediaItem["type"], title };
  const opt = ["group", "country", "epgId", "year", "rating", "contentRating", "rawId", "ext", "seriesKey", "seriesTitle", "ua", "referer"] as const;
  for (const k of opt) {
    const v = str(x[k], 512);
    if (v) (it as unknown as Record<string, unknown>)[k] = v;
  }
  for (const k of ["url", "poster", "backdrop"] as const) {
    const v = httpUrl(x[k]);
    if (v) it[k] = v;
  }
  const plot = str(x.plot, 4000);
  if (plot) it.plot = plot;
  for (const k of ["season", "episode"] as const) if (typeof x[k] === "number" && isFinite(x[k] as number)) it[k] = x[k] as number;
  return it;
}

export function sanitizeBackup(x: unknown): BackupData {
  if (!isObj(x) || x.v !== 1) throw new Error("Versión de copia no compatible");
  const sources = (Array.isArray(x.sources) ? x.sources : []).slice(0, 50).map(sanitizeSource).filter((s): s is Source => !!s);
  const favorites = (Array.isArray(x.favorites) ? x.favorites : []).slice(0, 5000).map(sanitizeItem).filter((s): s is MediaItem => !!s);
  const out: BackupData = { v: 1, createdAt: typeof x.createdAt === "number" ? x.createdAt : Date.now(), sources, favorites };
  if (isObj(x.customGroups)) {
    const names = (Array.isArray(x.customGroups.names) ? x.customGroups.names : []).map((n) => str(n, 80)).filter((n): n is string => !!n).slice(0, 200);
    const assign: Record<string, string> = {};
    if (isObj(x.customGroups.assign))
      for (const [k, v] of Object.entries(x.customGroups.assign).slice(0, 20000)) {
        const g = str(v, 80);
        if (k.length <= 512 && g && names.includes(g)) assign[k] = g;
      }
    out.customGroups = { names, assign };
  }
  if (isObj(x.settings)) {
    out.settings = {
      omdbKey: str(x.settings.omdbKey, 64),
      theme: x.settings.theme === "light" ? "light" : x.settings.theme === "dark" ? "dark" : undefined,
      autoplayNext: typeof x.settings.autoplayNext === "boolean" ? x.settings.autoplayNext : undefined,
    };
  }
  if (!out.sources.length && !out.favorites.length) throw new Error("La copia no contiene cuentas ni favoritos");
  return out;
}

/** Misma cuenta = mismo tipo + servidor/URL + usuario (para no duplicar al restaurar). */
export const sourceIdentity = (s: Source) =>
  s.kind === "m3u" ? `m3u|${s.url ?? s.id}` : `${s.kind}|${s.server.replace(/\/+$/, "").toLowerCase()}|${s.username.toLowerCase()}`;

/** Cuentas sueltas enviadas desde el teléfono (sin código): Xtream, enlace get.php o lista M3U. */
export function sourceFromFields(f: { kind?: string; name?: string; server?: string; username?: string; password?: string; url?: string }): Source | null {
  const base = { id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36), createdAt: Date.now(), name: (f.name ?? "").trim().slice(0, 120) };
  let url = (f.url ?? "").trim();
  if (url && !/^https?:\/\//i.test(url)) url = `http://${url}`;
  // Enlace get.php completo → cuenta Xtream
  if (url) {
    try {
      const u = new URL(url);
      if (/(get|player_api)\.php$/i.test(u.pathname) && u.searchParams.get("username"))
        return sanitizeSource({ ...base, kind: "xtream", name: base.name || u.host, server: `${u.protocol}//${u.host}`, username: u.searchParams.get("username"), password: u.searchParams.get("password") ?? "" });
      return sanitizeSource({ ...base, kind: "m3u", name: base.name || u.host, url });
    } catch {
      return null;
    }
  }
  let server = (f.server ?? "").trim();
  if (!server) return null;
  if (!/^https?:\/\//i.test(server)) server = `http://${server}`;
  try {
    const u = new URL(server);
    server = `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, "")}`;
    return sanitizeSource({ ...base, kind: "xtream", name: base.name || u.host, server, username: (f.username ?? "").trim(), password: f.password ?? "" });
  } catch {
    return null;
  }
}
