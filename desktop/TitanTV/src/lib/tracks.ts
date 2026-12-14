// 2.0.23 – Audio y subtítulos en el reproductor web (Windows). Lee las pistas de hls.js o, en
// archivos directos, las del propio <video>, con sus detalles (idioma, canales, formato).
// La elección se recuerda (idioma) y se aplica a la siguiente película o capítulo.
import type Hls from "hls.js";

export interface TrackOption {
  id: number;
  name: string;
  detail?: string;
}

export interface TrackState {
  audio: TrackOption[];
  audioSel: number;
  subs: TrackOption[];
  subSel: number;
}

const ALANG = "titan.alang";
const SLANG = "titan.slang";

function store(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* sin almacenamiento */
  }
}
function load(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}

export function langName(code?: string | null): string | undefined {
  if (!code || code === "und") return undefined;
  try {
    const n = new Intl.DisplayNames(["es"], { type: "language" }).of(code);
    return n ? n[0].toUpperCase() + n.slice(1) : code;
  } catch {
    return code;
  }
}

function channels(c?: string | number): string | undefined {
  const n = Number(String(c ?? "").split("/")[0]);
  if (!n) return undefined;
  return n === 1 ? "Mono" : n === 2 ? "Estéreo" : n === 6 ? "5.1" : n === 8 ? "7.1" : `${n} canales`;
}

function codec(c?: string): string | undefined {
  if (!c) return undefined;
  const s = c.toLowerCase();
  if (s.startsWith("ec-3") || s.startsWith("eac3")) return "Dolby Digital Plus";
  if (s.startsWith("ac-3") || s.startsWith("ac3")) return "Dolby Digital";
  if (s.startsWith("mp4a.40") || s.startsWith("aac")) return "AAC";
  if (s.startsWith("mp4a.6") || s.startsWith("mp3")) return "MP3";
  if (s.startsWith("opus")) return "Opus";
  return c;
}

function title(name: string | undefined, lang: string | undefined, fallback: string): string {
  const l = langName(lang);
  const n = name?.trim();
  if (n && l && !n.toLowerCase().includes(l.toLowerCase())) return `${n} (${l})`;
  return n || l || fallback;
}

type VideoTracks = HTMLVideoElement & {
  audioTracks?: ArrayLike<{ id: string; label: string; language: string; enabled: boolean }>;
};

export function readTracks(hls: Hls | null, v: HTMLVideoElement | null): TrackState {
  const out: TrackState = { audio: [], audioSel: -1, subs: [], subSel: -1 };
  if (hls) {
    out.audio = hls.audioTracks.map((t, i) => ({
      id: i,
      name: title(t.name, t.lang, `Audio ${i + 1}`),
      detail: [codec(t.audioCodec), channels(t.channels), t.default ? "Predeterminada" : undefined].filter(Boolean).join(" · ") || undefined,
    }));
    out.audioSel = hls.audioTrack;
    out.subs = hls.subtitleTracks.map((t, i) => ({
      id: i,
      name: title(t.name, t.lang, `Subtítulo ${i + 1}`),
      detail: [t.forced ? "Forzados" : undefined, t.default ? "Predeterminada" : undefined].filter(Boolean).join(" · ") || undefined,
    }));
    out.subSel = hls.subtitleDisplay ? hls.subtitleTrack : -1;
    if (out.audio.length || out.subs.length) return out;
  }
  if (v) {
    const at = (v as VideoTracks).audioTracks;
    if (at && at.length > 1) {
      for (let i = 0; i < at.length; i++) {
        out.audio.push({ id: i, name: title(at[i].label, at[i].language, `Audio ${i + 1}`) });
        if (at[i].enabled) out.audioSel = i;
      }
    }
    for (let i = 0; i < v.textTracks.length; i++) {
      const t = v.textTracks[i];
      if (t.kind !== "subtitles" && t.kind !== "captions") continue;
      out.subs.push({ id: i, name: title(t.label, t.language, `Subtítulo ${out.subs.length + 1}`), detail: t.kind === "captions" ? "Para sordos (SDH)" : undefined });
      if (t.mode === "showing") out.subSel = i;
    }
  }
  return out;
}

export function setAudio(hls: Hls | null, v: HTMLVideoElement | null, id: number) {
  if (hls && hls.audioTracks.length) {
    hls.audioTrack = id;
    store(ALANG, hls.audioTracks[id]?.lang ?? "");
    return;
  }
  const at = (v as VideoTracks | null)?.audioTracks;
  if (at) {
    for (let i = 0; i < at.length; i++) at[i].enabled = i === id;
    store(ALANG, at[id]?.language ?? "");
  }
}

export function setSub(hls: Hls | null, v: HTMLVideoElement | null, id: number) {
  if (hls && hls.subtitleTracks.length) {
    hls.subtitleTrack = id;
    hls.subtitleDisplay = id >= 0;
    store(SLANG, id >= 0 ? hls.subtitleTracks[id]?.lang ?? "" : "off");
    return;
  }
  if (!v) return;
  for (let i = 0; i < v.textTracks.length; i++) v.textTracks[i].mode = i === id ? "showing" : "disabled";
  store(SLANG, id >= 0 ? v.textTracks[id]?.language ?? "" : "off");
}

/** Aplica el idioma elegido la última vez (audio y subtítulos) en cuanto hay pistas. */
export function applyRemembered(hls: Hls | null, v: HTMLVideoElement | null) {
  const a = load(ALANG);
  const s = load(SLANG);
  if (hls) {
    if (a) {
      const i = hls.audioTracks.findIndex((t) => t.lang === a);
      if (i >= 0 && i !== hls.audioTrack) hls.audioTrack = i;
    }
    if (s === "off") hls.subtitleDisplay = false;
    else if (s) {
      const i = hls.subtitleTracks.findIndex((t) => t.lang === s);
      if (i >= 0) {
        hls.subtitleTrack = i;
        hls.subtitleDisplay = true;
      }
    }
    return;
  }
  if (!v) return;
  if (s && s !== "off") {
    for (let i = 0; i < v.textTracks.length; i++) {
      const t = v.textTracks[i];
      if ((t.kind === "subtitles" || t.kind === "captions") && t.language === s) {
        t.mode = "showing";
        break;
      }
    }
  }
}
