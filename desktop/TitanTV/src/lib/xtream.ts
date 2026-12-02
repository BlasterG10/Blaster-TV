import { getJson } from "./net";
import { cleanMetaText, type Meta } from "./metadata";
import { adultLast, classifyContent } from "./parental";
import type { Catalog, Category, EpgProgram, MediaItem, XtreamSource } from "./types";
import { resolveCountry, UNKNOWN_COUNTRY } from "./classify";

interface XCat {
  category_id: string;
  category_name: string;
}
interface XLive {
  category_name?: string;
  stream_id: number;
  name: string;
  stream_icon?: string;
  epg_channel_id?: string;
  category_id?: string;
  content_rating?: string;
  mpaa?: string;
  age?: string | number;
}
interface XVod {
  category_name?: string;
  stream_id: number;
  name: string;
  stream_icon?: string;
  category_id?: string;
  container_extension?: string;
  rating?: string | number;
  year?: string;
  plot?: string;
  content_rating?: string;
  mpaa?: string;
  age?: string | number;
}
interface XSeries {
  category_name?: string;
  series_id: number;
  name: string;
  cover?: string;
  category_id?: string;
  plot?: string;
  rating?: string | number;
  releaseDate?: string;
  year?: string;
  backdrop_path?: string[];
  content_rating?: string;
  mpaa?: string;
  age?: string | number;
}
interface XEpisode {
  id: string;
  episode_num: number | string;
  title: string;
  container_extension?: string;
  season?: number;
  info?: { movie_image?: string; plot?: string; duration?: string };
}

export function normalizeServer(server: string): string {
  let s = server.trim();
  if (!/^https?:\/\//i.test(s)) s = "http://" + s;
  return s.replace(/\/+$/, "").replace(/\/(player_api\.php|get\.php).*$/i, "");
}

const api = (s: XtreamSource, params: Record<string, string> = {}) => {
  const q = new URLSearchParams({ username: s.username, password: s.password, ...params });
  return `${normalizeServer(s.server)}/player_api.php?${q}`;
};

export async function xtreamLogin(s: XtreamSource) {
  const r = await getJson<{ user_info?: { auth?: number; status?: string; exp_date?: string | null; max_connections?: string } }>(api(s));
  if (!r?.user_info || Number(r.user_info.auth) !== 1) throw new Error("Usuario o contraseña incorrectos");
  return r.user_info;
}

const CATALOG_TIMEOUT_MS = 120_000;
const arr = <T,>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);

export async function xtreamCatalog(s: XtreamSource): Promise<Catalog> {
  const base = normalizeServer(s.server);
  // Los paneles grandes tardan en responder get_live_streams / get_vod_streams: 30 s era poco y un
  // tiempo agotado se convertía en lista vacía. Cada llamada se tolera por separado, pero si el
  // catálogo completo llega vacío se lanza un error para no pisar la copia buena en caché.
  let failed: unknown;
  const call = <T,>(action: string) =>
    getJson<T[]>(api(s, { action }), { timeoutMs: CATALOG_TIMEOUT_MS }).catch((e) => {
      failed ??= e;
      return [] as T[];
    });
  const [lc, ls, vc, vs, sc, ss] = await Promise.all([
    call<XCat>("get_live_categories"),
    call<XLive>("get_live_streams"),
    call<XCat>("get_vod_categories"),
    call<XVod>("get_vod_streams"),
    call<XCat>("get_series_categories"),
    call<XSeries>("get_series"),
  ]);
  if (!arr(ls).length && !arr(vs).length && !arr(ss).length) {
    throw failed instanceof Error ? failed : new Error("El servidor devolvió un catálogo vacío");
  }

  const categories: Category[] = [
    ...arr<XCat>(lc).map((c) => ({ id: `live:${c.category_id}`, name: c.category_name, type: "live" as const })),
    ...arr<XCat>(vc).map((c) => ({ id: `movie:${c.category_id}`, name: c.category_name, type: "movie" as const })),
    ...arr<XCat>(sc).map((c) => ({ id: `series:${c.category_id}`, name: c.category_name, type: "series" as const })),
  ];

  const enc = (v: string) => encodeURIComponent(v);
  const creds = `${enc(s.username)}/${enc(s.password)}`;

  // Como en Magis: si el proveedor no publica categorías, se usa category_name,
  // "Categoría N" o el país deducido del nombre.
  const catNames = new Map(categories.map((c) => [c.id, c.name]));
  const groupFor = (type: "live" | "movie" | "series", row: { category_id?: string | number; category_name?: string }, name: string) => {
    if (row.category_id != null && row.category_id !== "") {
      const id = `${type}:${String(row.category_id)}`;
      if (!catNames.has(id)) {
        const label = row.category_name || `Categoría ${row.category_id}`;
        catNames.set(id, label);
        categories.push({ id, name: label, type });
      }
      return id;
    }
    const c = resolveCountry(name);
    const label = c !== UNKNOWN_COUNTRY ? c : "General";
    const id = `${type}:~${label}`;
    if (!catNames.has(id)) {
      catNames.set(id, label);
      categories.push({ id, name: label, type });
    }
    return id;
  };
  const countryFor = (group: string, name: string) => resolveCountry(catNames.get(group), name);
  const sortAdultLast = (items: MediaItem[]) => adultLast(items, (item) => catNames.get(item.group ?? ""));

  const live: MediaItem[] = arr<XLive>(ls).map((c) => {
    const group = groupFor("live", c, c.name);
    return {
      key: `${s.id}:live:${c.stream_id}`, sourceId: s.id, type: "live", title: c.name,
      poster: c.stream_icon || undefined, group, epgId: c.epg_channel_id || undefined,
      contentRating: classifyContent(c.name, catNames.get(group), c.category_name, c.mpaa, typeof c.age === "number" ? `${c.age}+` : c.age, c.content_rating),
      rawId: String(c.stream_id),
      url: `${base}/live/${creds}/${c.stream_id}.${s.liveFormat === "ts" ? "ts" : "m3u8"}`,
    };
  });

  const movies: MediaItem[] = arr<XVod>(vs).map((m) => {
    const group = groupFor("movie", m, m.name);
    return {
      key: `${s.id}:movie:${m.stream_id}`, sourceId: s.id, type: "movie", title: m.name,
      poster: m.stream_icon || undefined, group,
      rating: m.rating ? String(m.rating) : undefined, year: m.year, plot: m.plot,
      contentRating: classifyContent(m.name, catNames.get(group), m.category_name, m.mpaa, typeof m.age === "number" ? `${m.age}+` : m.age, m.content_rating),
      rawId: String(m.stream_id), ext: m.container_extension || "mp4",
      url: `${base}/movie/${creds}/${m.stream_id}.${m.container_extension || "mp4"}`,
    };
  });

  const series: MediaItem[] = arr<XSeries>(ss).map((x) => {
    const group = groupFor("series", x, x.name);
    return {
      key: `${s.id}:series:${x.series_id}`, sourceId: s.id, type: "series", title: x.name,
      poster: x.cover || undefined, backdrop: x.backdrop_path?.[0], group, plot: x.plot,
      contentRating: classifyContent(x.name, catNames.get(group), x.category_name, x.mpaa, typeof x.age === "number" ? `${x.age}+` : x.age, x.content_rating),
      rating: x.rating ? String(x.rating) : undefined, year: x.year || x.releaseDate?.slice(0, 4), rawId: String(x.series_id),
    };
  });

  for (const i of live) i.country = countryFor(i.group!, i.title);
  for (const i of movies) i.country = countryFor(i.group!, i.title);
  for (const i of series) i.country = countryFor(i.group!, i.title);

  return { sourceId: s.id, loadedAt: Date.now(), categories, live: sortAdultLast(live), movies: sortAdultLast(movies), series: sortAdultLast(series), epgUrl: `${base}/xmltv.php?username=${enc(s.username)}&password=${enc(s.password)}` };
}

/** Clasifica también las copias de catálogo de versiones anteriores y reordena adultos al final. */
export function normalizeXtreamCatalog(catalog: Catalog): Catalog {
  const names = new Map(catalog.categories.map((category) => [category.id, category.name]));
  const normalize = (items: MediaItem[]) => {
    for (const item of items) item.contentRating ??= classifyContent(item.title, names.get(item.group ?? ""));
    return adultLast(items, (item) => names.get(item.group ?? ""));
  };
  return { ...catalog, live: normalize(catalog.live), movies: normalize(catalog.movies), series: normalize(catalog.series) };
}

export async function xtreamEpisodes(s: XtreamSource, series: MediaItem): Promise<MediaItem[]> {
  const base = normalizeServer(s.server);
  const r = await getJson<{ episodes?: Record<string, XEpisode[]> | XEpisode[][] }>(
    api(s, { action: "get_series_info", series_id: series.rawId! }),
  );
  const creds = `${encodeURIComponent(s.username)}/${encodeURIComponent(s.password)}`;
  const out: MediaItem[] = [];
  const groups = r.episodes ? Object.entries(r.episodes) : [];
  for (const [seasonKey, eps] of groups) {
    for (const e of arr<XEpisode>(eps)) {
      const season = Number(e.season ?? seasonKey) || 1;
      const ext = e.container_extension || "mp4";
      out.push({
        key: `${s.id}:episode:${e.id}`,
        sourceId: s.id,
        type: "episode",
        title: e.title || `Episodio ${e.episode_num}`,
        poster: e.info?.movie_image || series.poster,
        plot: e.info?.plot,
        contentRating: series.contentRating,
        season,
        episode: Number(e.episode_num) || 0,
        seriesKey: series.key,
        seriesTitle: series.title,
        rawId: e.id,
        ext,
        url: `${base}/series/${creds}/${e.id}.${ext}`,
      });
    }
  }
  return out.sort((a, b) => (a.season! - b.season!) || (a.episode! - b.episode!));
}

/** Obtiene la ficha directamente del proveedor Xtream, sin requerir una clave OMDb. */
export async function xtreamVodInfo(s: XtreamSource, item: MediaItem): Promise<Meta | null> {
  if (!item.rawId) return null;
  const r = await getJson<{ info?: Record<string, unknown>; movie_data?: Record<string, unknown> }>(
    api(s, { action: "get_vod_info", vod_id: item.rawId }),
    { signal: AbortSignal.timeout(7000) },
  );
  const info = r.info ?? {};
  const movie = r.movie_data ?? {};
  const str = (...values: unknown[]) => {
    for (const value of values) {
      if (typeof value === "string") {
        const clean = cleanMetaText(value);
        if (clean) return clean;
      }
    }
    return undefined;
  };
  const directRating = Number(info.rating);
  const rating = directRating > 0 ? directRating : Number(info.rating_5based) > 0 ? Number(info.rating_5based) * 2 : 0;
  const released = str(info.releasedate, info.releaseDate, movie.year);
  const age = typeof info.age === "number" ? `${info.age}+` : str(info.age);
  const parentalRating = classifyContent(item.title, str(info.mpaa, info.content_rating) ?? age, item.contentRating);
  return {
    title: str(movie.name, item.title),
    year: str(info.year, released?.slice(0, 4), movie.year),
    plot: str(info.plot, info.description, movie.plot),
    contentRating: parentalRating === "Unrated" ? undefined : parentalRating,
    poster: str(info.movie_image, movie.stream_icon, item.poster),
    rating: rating != null && Number(rating) > 0 ? String(rating) : undefined,
    genre: str(info.genre),
    runtime: str(info.duration),
    cast: str(info.cast),
    source: "Xtream",
  };
}

function b64(s?: string): string {
  if (!s) return "";
  try {
    return decodeURIComponent(escape(atob(s)));
  } catch {
    return s;
  }
}

export async function xtreamShortEpg(s: XtreamSource, streamId: string): Promise<EpgProgram[]> {
  const r = await getJson<{ epg_listings?: Array<{ title: string; description?: string; start_timestamp?: string; stop_timestamp?: string }> }>(
    api(s, { action: "get_short_epg", stream_id: streamId, limit: "6" }),
  );
  return arr<{ title: string; description?: string; start_timestamp?: string; stop_timestamp?: string }>(r.epg_listings).map((p) => ({
    title: b64(p.title),
    desc: b64(p.description),
    start: Number(p.start_timestamp) * 1000,
    end: Number(p.stop_timestamp) * 1000,
  }));
}
