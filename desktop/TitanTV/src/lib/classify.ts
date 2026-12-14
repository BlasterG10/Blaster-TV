// Portado de MagisWindowsNative (Services/MediaKindClassifier.cs y CountryResolver.cs).
//
// Las listas M3U no dicen si una entrada es película o episodio: se decide por
// lo que muestra la propia entrada, como en Magis:
//   • direcciones tipo Xtream  …/movie/u/p/123.mp4  y  …/series/u/p/456.mkv
//   • archivos de vídeo (.mp4, .mkv, .avi …) en lugar de un directo (.m3u8, .ts, sin extensión)
//   • marcas de episodio en el título: "Show S01E02", "Show S1 E2", "Show T1E2", "Show 1x02"
// Los canales 24/7 (.m3u8) siguen siendo TV en vivo.

export type Kind = "Live" | "Movie" | "Episode";
export interface KindResult {
  kind: Kind;
  seriesTitle: string;
  season: number;
  episode: number;
}

const SxxEyy = /^(?<t>.*?)[\s._\-–:]*[[(]?\b[ST]\s*(?<s>\d{1,3})\s*[._-]?\s*E[Pp]?\.?\s*(?<e>\d{1,4})\b/i;
const NxNN = /^(?<t>.*?)[\s._\-–:]+(?<s>\d{1,2})x(?<e>\d{2,3})\b/i;
const VIDEO_FILES = [".mp4", ".mkv", ".avi", ".mov", ".wmv", ".flv", ".webm", ".m4v", ".mpg", ".mpeg"];

function pathOf(url: string): string {
  let start = url.indexOf("://");
  start = start < 0 ? 0 : url.indexOf("/", start + 3);
  if (start < 0) return "";
  const q = url.slice(start).search(/[?#]/);
  return (q < 0 ? url.slice(start) : url.slice(start, start + q)).toLowerCase();
}

const isDigit = (c: string) => c >= "0" && c <= "9";

/** Todas las marcas soportadas tienen un dígito justo antes/después de una "x" (1x02) o una "E" (S01E02, S1 E2). */
function hasEpisodeMarker(name: string): boolean {
  for (let i = 1; i < name.length - 1; i++) {
    const c = name[i];
    if (!isDigit(name[i + 1])) continue;
    if ((c === "x" || c === "X") && isDigit(name[i - 1])) return true;
    if ((c === "e" || c === "E") && (isDigit(name[i - 1]) || name[i - 1] === " ")) return true;
  }
  return false;
}

function tryEpisode(name: string): { title: string; season: number; episode: number } | null {
  if (!hasEpisodeMarker(name)) return null;
  const m = SxxEyy.exec(name) ?? NxNN.exec(name);
  if (!m?.groups) return null;
  const title = m.groups.t.trim().replace(/^[\s\-–._:[(]+|[\s\-–._:[(]+$/g, "");
  if (!title) return null;
  return { title, season: Number(m.groups.s) || 0, episode: Number(m.groups.e) || 0 };
}

export function classify(url: string, name: string): KindResult {
  const path = pathOf(url);
  const xtreamMovie = path.includes("/movie/");
  const xtreamSeries = path.includes("/series/");
  const videoFile = VIDEO_FILES.some((e) => path.endsWith(e));

  // Comprobaciones baratas primero: casi todo es un canal en vivo.
  if (!xtreamMovie && !xtreamSeries && !videoFile && !hasEpisodeMarker(name)) return { kind: "Live", seriesTitle: "", season: 0, episode: 0 };

  const ep = tryEpisode(name);
  if (ep) return { kind: "Episode", seriesTitle: ep.title, season: ep.season, episode: ep.episode };
  if (xtreamSeries) return { kind: "Episode", seriesTitle: name.trim(), season: 1, episode: 0 };
  if (xtreamMovie || videoFile) return { kind: "Movie", seriesTitle: "", season: 0, episode: 0 };
  return { kind: "Live", seriesTitle: "", season: 0, episode: 0 };
}

// ---------------------------------------------------------------- Países
// Lista de Magis + códigos de 2 letras habituales en paneles IPTV (MX, AR, CO…).

export const UNKNOWN_COUNTRY = "Sin país identificado";

const COUNTRIES: Array<[string, string[]]> = [
  ["Argentina", ["ARGENTINA", "ARG", "AR"]], ["Bolivia", ["BOLIVIA", "BOL", "BO"]],
  ["Brasil", ["BRASIL", "BRAZIL", "BR"]], ["Chile", ["CHILE", "CHI", "CL"]],
  ["Colombia", ["COLOMBIA", "COL", "CO"]], ["Costa Rica", ["COSTA RICA", "CRI", "CR"]],
  ["Cuba", ["CUBA"]], ["Ecuador", ["ECUADOR", "ECU", "EC"]],
  ["El Salvador", ["EL SALVADOR", "SLV", "SV"]], ["España", ["ESPAÑA", "SPAIN", "ESPANA", "ES"]],
  ["Estados Unidos", ["USA", "US", "UNITED STATES", "ESTADOS UNIDOS", "EEUU", "EE.UU"]],
  ["Guatemala", ["GUATEMALA", "GUA", "GT"]], ["Honduras", ["HONDURAS", "HON", "HN"]],
  ["México", ["MEXICO", "MÉXICO", "MEX", "MX"]], ["Nicaragua", ["NICARAGUA", "NIC"]],
  ["Panamá", ["PANAMA", "PANAMÁ", "PAN"]], ["Paraguay", ["PARAGUAY", "PAR", "PY"]],
  ["Perú", ["PERU", "PERÚ", "PER", "PE"]], ["Puerto Rico", ["PUERTO RICO", "PRI", "PR"]],
  ["República Dominicana", ["REPUBLICA DOMINICANA", "REPÚBLICA DOMINICANA", "DOMINICAN REPUBLIC", "DO"]],
  ["Uruguay", ["URUGUAY", "URU", "UY"]], ["Venezuela", ["VENEZUELA", "VEN", "VE"]],
  ["Reino Unido", ["UNITED KINGDOM", "UK", "REINO UNIDO", "BRITAIN"]],
];

const cache = new Map<string, string>();
const isUpperAscii = (c: string | undefined) => !!c && c >= "A" && c <= "Z";

/** Mismo criterio que Magis: el token no puede ir pegado a otra letra ASCII. */
function containsToken(text: string, token: string): boolean {
  let start = 0;
  while (start <= text.length - token.length) {
    const i = text.indexOf(token, start);
    if (i < 0) return false;
    const end = i + token.length;
    if (!isUpperAscii(text[i - 1]) && !isUpperAscii(text[end])) return true;
    start = i + 1;
  }
  return false;
}

function lookup(value: string): string | null {
  const cacheable = value.length <= 80;
  if (cacheable && cache.has(value)) return cache.get(value) || null;
  const upper = value.toUpperCase();
  let found: string | null = null;
  outer: for (const [name, tokens] of COUNTRIES) {
    for (const t of tokens) {
      if (containsToken(upper, t)) {
        found = name;
        break outer;
      }
    }
  }
  if (cacheable && cache.size < 20000) cache.set(value, found ?? "");
  return found;
}

/** Devuelve el primer país que aparezca en los valores dados (tvg-country, categoría, nombre). */
export function resolveCountry(...values: Array<string | undefined>): string {
  for (const v of values) {
    if (!v || !v.trim()) continue;
    const hit = lookup(v);
    if (hit) return hit;
  }
  return UNKNOWN_COUNTRY;
}
