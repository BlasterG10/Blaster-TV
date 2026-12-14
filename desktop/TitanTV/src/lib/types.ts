export type SourceKind = "m3u" | "xtream" | "jellyfin";

export interface SourceBase {
  id: string;
  name: string;
  kind: SourceKind;
  createdAt: number;
}

export interface M3uSource extends SourceBase {
  kind: "m3u";
  /** URL remota; si se cargó desde archivo, el texto vive en IndexedDB. */
  url?: string;
  fromFile?: boolean;
  epgUrl?: string;
}

export interface XtreamSource extends SourceBase {
  kind: "xtream";
  server: string;
  username: string;
  password: string;
  /** "m3u8" (recomendado, funciona en todos los WebView) o "ts". */
  liveFormat: "m3u8" | "ts";
}

export interface JellyfinSource extends SourceBase {
  kind: "jellyfin";
  server: string;
  username: string;
  userId?: string;
  /** Token sólo si el usuario marcó "recordar sesión". */
  token?: string;
}

export type Source = M3uSource | XtreamSource | JellyfinSource;

import type { ContentRating } from "./parental";

export type MediaType = "live" | "movie" | "series" | "episode";

export interface MediaItem {
  /** `${sourceId}:${type}:${rawId}` */
  key: string;
  sourceId: string;
  type: MediaType;
  title: string;
  poster?: string;
  backdrop?: string;
  group?: string;
  /** País detectado (CountryResolver de Magis) */
  country?: string;
  url?: string;
  ua?: string;
  referer?: string;
  epgId?: string;
  year?: string;
  rating?: string;
  contentRating?: ContentRating;
  plot?: string;
  rawId?: string;
  ext?: string;
  /** Para episodios */
  season?: number;
  episode?: number;
  seriesKey?: string;
  seriesTitle?: string;
}

export interface Category {
  id: string;
  name: string;
  type: MediaType;
}

export interface Catalog {
  sourceId: string;
  loadedAt: number;
  categories: Category[];
  live: MediaItem[];
  movies: MediaItem[];
  series: MediaItem[];
  /** Episodios de M3U agrupados por serie (las fuentes Xtream/Jellyfin los piden bajo demanda). */
  episodesBySeries?: Record<string, MediaItem[]>;
  epgUrl?: string;
  /** Varias guías cuando se combinan fuentes */
  epgUrls?: string[];
}

export interface EpgProgram {
  title: string;
  start: number;
  end: number;
  desc?: string;
}

export interface HistoryEntry {
  item: MediaItem;
  at: number;
  position?: number;
  duration?: number;
}
