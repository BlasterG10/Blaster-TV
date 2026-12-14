import type { Catalog, Category, MediaItem } from "./types";
import { classify, resolveCountry } from "./classify";

const ATTR_RE = /([a-zA-Z0-9_-]+)="([^"]*)"/g;

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export interface ParsedM3u {
  epgUrl?: string;
  entries: Array<{
    title: string;
    url: string;
    attrs: Record<string, string>;
    ua?: string;
    referer?: string;
  }>;
}

export function parseM3u(text: string): ParsedM3u {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  const out: ParsedM3u = { entries: [] };
  let cur: { title: string; attrs: Record<string, string>; ua?: string; referer?: string } | null = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#EXTM3U")) {
      const m = /(?:url-tvg|x-tvg-url)="([^"]+)"/.exec(line);
      if (m) out.epgUrl = m[1].split(",")[0].trim();
      continue;
    }
    if (line.startsWith("#EXTINF")) {
      const attrs: Record<string, string> = {};
      const head = line.slice(0, line.lastIndexOf(",") > 0 ? line.lastIndexOf(",") : line.length);
      let m: RegExpExecArray | null;
      ATTR_RE.lastIndex = 0;
      while ((m = ATTR_RE.exec(head))) attrs[m[1].toLowerCase()] = m[2];
      const comma = findTitleComma(line);
      const title = (comma >= 0 ? line.slice(comma + 1) : "").trim() || attrs["tvg-name"] || "Sin nombre";
      cur = { title, attrs };
      continue;
    }
    if (line.startsWith("#EXTVLCOPT:")) {
      if (!cur) continue;
      const opt = line.slice(11);
      if (/^http-user-agent=/i.test(opt)) cur.ua = opt.split("=").slice(1).join("=");
      if (/^http-referr?er=/i.test(opt)) cur.referer = opt.split("=").slice(1).join("=");
      continue;
    }
    if (line.startsWith("#EXTGRP:")) {
      if (cur) cur.attrs["group-title"] ||= line.slice(8).trim();
      continue;
    }
    if (line.startsWith("#")) continue;
    if (cur) {
      // Soporte para "url|User-Agent=...&Referer=..." (formato Kodi)
      let url = line;
      let ua = cur.ua;
      let referer = cur.referer;
      const pipe = line.indexOf("|");
      if (pipe > 0) {
        url = line.slice(0, pipe);
        new URLSearchParams(line.slice(pipe + 1)).forEach((v, k) => {
          if (/user-agent/i.test(k)) ua = v;
          if (/referr?er/i.test(k)) referer = v;
        });
      }
      out.entries.push({ title: cur.title, url, attrs: cur.attrs, ua, referer });
      cur = null;
    }
  }
  return out;
}

/** La coma del título es la primera fuera de comillas. */
function findTitleComma(line: string): number {
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQ = !inQ;
    else if (c === "," && !inQ) return i;
  }
  return -1;
}

export function m3uToCatalog(sourceId: string, text: string): Catalog {
  const parsed = parseM3u(text);
  const live: MediaItem[] = [];
  const movies: MediaItem[] = [];
  const seriesMap = new Map<string, MediaItem>();
  const episodesBySeries: Record<string, MediaItem[]> = {};
  const cats = new Map<string, Category>();

  const addCat = (type: Category["type"], name: string) => {
    const id = `${type}:${name}`;
    if (!cats.has(id)) cats.set(id, { id, name, type });
    return id;
  };

  for (const e of parsed.entries) {
    if (!/^https?:\/\//i.test(e.url)) continue; // rtmp/rtsp no se pueden reproducir en el WebView
    const group = e.attrs["group-title"] || "General";
    const poster = e.attrs["tvg-logo"] || undefined;
    const country = resolveCountry(e.attrs["tvg-country"] || e.attrs["country"], group, e.title);
    const k = classify(e.url, e.title);
    const base = { sourceId, poster, url: e.url, ua: e.ua, referer: e.referer, country };

    if (k.kind === "Episode") {
      const showTitle = k.seriesTitle || e.title;
      const seriesKey = `${sourceId}:series:${hash(showTitle.toLowerCase())}`;
      if (!seriesMap.has(seriesKey)) {
        seriesMap.set(seriesKey, {
          key: seriesKey,
          sourceId,
          type: "series",
          title: showTitle,
          poster,
          country,
          group: addCat("series", group),
        });
        episodesBySeries[seriesKey] = [];
      }
      const list = episodesBySeries[seriesKey];
      list.push({
        ...base,
        key: `${sourceId}:episode:${hash(e.url)}`,
        type: "episode",
        title: e.title,
        season: k.season || 1,
        episode: k.episode || list.length + 1,
        seriesKey,
        seriesTitle: showTitle,
      });
    } else if (k.kind === "Movie") {
      movies.push({
        ...base,
        key: `${sourceId}:movie:${hash(e.url)}`,
        type: "movie",
        title: e.title,
        group: addCat("movie", group),
      });
    } else {
      live.push({
        ...base,
        key: `${sourceId}:live:${hash(e.url + e.title)}`,
        type: "live",
        title: e.title,
        group: addCat("live", group),
        epgId: e.attrs["tvg-id"] || e.attrs["tvg-name"] || undefined,
      });
    }
  }

  for (const list of Object.values(episodesBySeries)) {
    list.sort((a, b) => (a.season! - b.season!) || (a.episode! - b.episode!));
  }

  return {
    sourceId,
    loadedAt: Date.now(),
    categories: [...cats.values()],
    live,
    movies,
    series: [...seriesMap.values()],
    episodesBySeries,
    epgUrl: parsed.epgUrl,
  };
}
