import { getJson, httpFetch } from "./net";
import type { Catalog, Category, JellyfinSource, MediaItem } from "./types";

const VERSION = "1.0.0";

function deviceId(): string {
  let id = localStorage.getItem("titan.deviceId");
  if (!id) {
    id = crypto.randomUUID?.() ?? String(Math.random()).slice(2);
    localStorage.setItem("titan.deviceId", id);
  }
  return id;
}

/** Tokens de sesión en memoria (no se guardan salvo "recordar sesión"). */
const sessionTokens = new Map<string, { token: string; userId: string }>();

export function jfServer(s: string): string {
  let u = s.trim();
  if (!/^https?:\/\//i.test(u)) u = "http://" + u;
  return u.replace(/\/+$/, "");
}

function authHeader(token?: string): string {
  const parts = [`Client="Titan TV"`, `Device="Titan TV"`, `DeviceId="${deviceId()}"`, `Version="${VERSION}"`];
  if (token) parts.push(`Token="${token}"`);
  return `MediaBrowser ${parts.join(", ")}`;
}

export function jfSession(src: JellyfinSource): { token: string; userId: string } | null {
  const mem = sessionTokens.get(src.id);
  if (mem) return mem;
  if (src.token && src.userId) return { token: src.token, userId: src.userId };
  return null;
}

export async function jellyfinLogin(src: JellyfinSource, password: string) {
  const r = await httpFetch(`${jfServer(src.server)}/Users/AuthenticateByName`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Emby-Authorization": authHeader() },
    body: JSON.stringify({ Username: src.username, Pw: password }),
  });
  if (r.status === 401) throw new Error("Usuario o contraseña incorrectos");
  if (!r.ok) throw new Error(`Jellyfin respondió HTTP ${r.status}`);
  const j = (await r.json()) as { AccessToken: string; User: { Id: string } };
  const sess = { token: j.AccessToken, userId: j.User.Id };
  sessionTokens.set(src.id, sess);
  return sess;
}

interface JfItem {
  Id: string;
  Name: string;
  Type: string;
  ProductionYear?: number;
  Overview?: string;
  CommunityRating?: number;
  ParentIndexNumber?: number;
  IndexNumber?: number;
  SeriesName?: string;
  ImageTags?: Record<string, string>;
  BackdropImageTags?: string[];
  Genres?: string[];
}

const image = (src: JellyfinSource, id: string, kind = "Primary", h = 420) =>
  `${jfServer(src.server)}/Items/${id}/Images/${kind}?maxHeight=${h}&quality=85`;

export function jfStreamUrl(src: JellyfinSource, itemId: string): string {
  const sess = jfSession(src);
  const q = new URLSearchParams({
    MediaSourceId: itemId,
    api_key: sess?.token ?? "",
    DeviceId: deviceId(),
    VideoCodec: "h264",
    AudioCodec: "aac,mp3",
    TranscodingMaxAudioChannels: "2",
    SegmentContainer: "ts",
    MaxStreamingBitrate: "20000000",
  });
  return `${jfServer(src.server)}/Videos/${itemId}/master.m3u8?${q}`;
}

async function jfGet<T>(src: JellyfinSource, path: string): Promise<T> {
  const sess = jfSession(src);
  if (!sess) throw new Error("JF_AUTH");
  try {
    return await getJson<T>(`${jfServer(src.server)}${path}`, {
      headers: { "X-Emby-Authorization": authHeader(sess.token) },
    });
  } catch (e) {
    if (/HTTP 401/.test(String(e))) {
      sessionTokens.delete(src.id);
      throw new Error("JF_AUTH");
    }
    throw e;
  }
}

function toItem(src: JellyfinSource, it: JfItem, type: MediaItem["type"]): MediaItem {
  return {
    key: `${src.id}:${type}:${it.Id}`,
    sourceId: src.id,
    type,
    title: it.Name,
    poster: it.ImageTags?.Primary ? image(src, it.Id) : undefined,
    backdrop: it.BackdropImageTags?.length ? image(src, it.Id, "Backdrop", 720) : undefined,
    year: it.ProductionYear ? String(it.ProductionYear) : undefined,
    plot: it.Overview,
    rating: it.CommunityRating ? it.CommunityRating.toFixed(1) : undefined,
    rawId: it.Id,
    group: it.Genres?.[0] ? `${type}:${it.Genres[0]}` : `${type}:Jellyfin`,
    url: type === "movie" || type === "episode" ? jfStreamUrl(src, it.Id) : undefined,
    season: it.ParentIndexNumber,
    episode: it.IndexNumber,
    seriesTitle: it.SeriesName,
  };
}

export async function jellyfinCatalog(src: JellyfinSource): Promise<Catalog> {
  const sess = jfSession(src)!;
  const fields = "Fields=Overview,Genres,ProductionYear&Recursive=true&SortBy=SortName&EnableImageTypes=Primary,Backdrop";
  const [mv, sr] = await Promise.all([
    jfGet<{ Items: JfItem[] }>(src, `/Users/${sess.userId}/Items?IncludeItemTypes=Movie&${fields}&Limit=5000`),
    jfGet<{ Items: JfItem[] }>(src, `/Users/${sess.userId}/Items?IncludeItemTypes=Series&${fields}&Limit=5000`),
  ]);
  const movies = mv.Items.map((i) => toItem(src, i, "movie"));
  const series = sr.Items.map((i) => toItem(src, i, "series"));
  const cats = new Map<string, Category>();
  for (const it of [...movies, ...series]) {
    const [type, ...rest] = it.group!.split(":");
    cats.set(it.group!, { id: it.group!, name: rest.join(":"), type: type as Category["type"] });
  }
  return { sourceId: src.id, loadedAt: Date.now(), categories: [...cats.values()], live: [], movies, series };
}

export async function jellyfinEpisodes(src: JellyfinSource, series: MediaItem): Promise<MediaItem[]> {
  const sess = jfSession(src)!;
  const r = await jfGet<{ Items: JfItem[] }>(src, `/Shows/${series.rawId}/Episodes?UserId=${sess.userId}&Fields=Overview`);
  return r.Items.map((i) => ({ ...toItem(src, i, "episode"), seriesKey: series.key, seriesTitle: series.title, poster: i.ImageTags?.Primary ? image(src, i.Id, "Primary", 300) : series.poster }));
}
