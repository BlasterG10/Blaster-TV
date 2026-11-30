// Metadatos (idea heredada de MagisTV / IPTV-PELIS): OMDb para películas y
// TVmaze para series. Sólo aportan fichas, nunca URLs de reproducción.
import { getJson } from "./net";
import { classifyContent, type ContentRating } from "./parental";

export interface Meta {
  title?: string;
  year?: string;
  plot?: string;
  poster?: string;
  rating?: string;
  genre?: string;
  runtime?: string;
  cast?: string;
  source: "OMDb" | "TVmaze" | "Xtream";
  contentRating?: ContentRating;
}

export function cleanMetaText(value?: string): string | undefined {
  if (!value?.trim() || /^n\/?a$/i.test(value.trim())) return undefined;
  const html = value.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li)>/gi, "\n");
  const decoded = typeof DOMParser === "undefined"
    ? html.replace(/<[^>]*>/g, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    : new DOMParser().parseFromString(html, "text/html").body.textContent || "";
  const text = decoded.replace(/\s+/g, " ").trim();
  return text && !/^n\/?a$/i.test(text) ? text : undefined;
}

const cache = new Map<string, Meta | null>();

/** Limpia títulos típicos de IPTV: "ES| Matrix (1999) [4K]" → "Matrix", 1999 */
export function cleanTitle(raw: string): { title: string; year?: string } {
  let t = raw.replace(/^[A-Z]{2,4}\s*[|:-]\s*/, "");
  const ym = /\((\d{4})\)|\b(19\d{2}|20\d{2})\b/.exec(t);
  const year = ym ? ym[1] || ym[2] : undefined;
  t = t
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(/\b(19\d{2}|20\d{2})\b/g, " ")
    .replace(/\b(4K|UHD|FHD|HD|SD|HEVC|H\.?265|LATINO|CASTELLANO|SUB|DUAL|MULTI)\b/gi, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  return { title: t || raw, year };
}

export async function omdbMovie(rawTitle: string, apiKey?: string): Promise<Meta | null> {
  if (!apiKey) return null;
  const { title, year } = cleanTitle(rawTitle);
  const k = `omdb:${title}:${year}`;
  if (cache.has(k)) return cache.get(k)!;
  const q = new URLSearchParams({ apikey: apiKey, t: title, plot: "short" });
  if (year) q.set("y", year);
  try {
    const r = await getJson<Record<string, string>>(`https://www.omdbapi.com/?${q}`, { signal: AbortSignal.timeout(7000) });
    const meta: Meta | null =
      r.Response === "True"
        ? {
            title: r.Title,
            year: r.Year,
            plot: cleanMetaText(r.Plot),
            poster: cleanMetaText(r.Poster),
            rating: cleanMetaText(r.imdbRating),
            contentRating: classifyContent(r.Rated) === "Unrated" ? undefined : classifyContent(r.Rated),
            genre: cleanMetaText(r.Genre),
            runtime: cleanMetaText(r.Runtime),
            cast: cleanMetaText(r.Actors),
            source: "OMDb",
          }
        : null;
    cache.set(k, meta);
    return meta;
  } catch {
    return null;
  }
}

export async function tvmazeShow(rawTitle: string): Promise<Meta | null> {
  const { title } = cleanTitle(rawTitle);
  const k = `tvmaze:${title}`;
  if (cache.has(k)) return cache.get(k)!;
  try {
    const r = await getJson<{
      name: string;
      premiered?: string;
      summary?: string;
      image?: { original?: string; medium?: string };
      rating?: { average?: number };
      genres?: string[];
    }>(`https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(title)}`, { signal: AbortSignal.timeout(7000) });
    const meta: Meta = {
      title: r.name,
      year: r.premiered?.slice(0, 4),
      plot: cleanMetaText(r.summary),
      poster: r.image?.original || r.image?.medium,
      rating: r.rating?.average ? String(r.rating.average) : undefined,
      genre: r.genres?.join(", "),
      source: "TVmaze",
    };
    cache.set(k, meta);
    return meta;
  } catch {
    cache.set(k, null);
    return null;
  }
}
