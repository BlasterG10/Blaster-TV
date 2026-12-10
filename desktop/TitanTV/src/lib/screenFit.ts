// Ajuste del vídeo a la pantalla de cada equipo (PC, teléfono, Fire TV / Android TV).
export type FitMode = "auto" | "contain" | "cover" | "fill" | "16:9" | "4:3";

export const FIT_MODES: Array<{ id: FitMode; label: string }> = [
  { id: "auto", label: "Automático" },
  { id: "contain", label: "Ajustar (sin recortar)" },
  { id: "cover", label: "Rellenar pantalla" },
  { id: "fill", label: "Estirar" },
  { id: "16:9", label: "Forzar 16:9" },
  { id: "4:3", label: "Forzar 4:3" },
];

export const nextFit = (m: FitMode): FitMode => FIT_MODES[(FIT_MODES.findIndex((x) => x.id === m) + 1) % FIT_MODES.length].id;
export const fitLabel = (m: FitMode) => FIT_MODES.find((x) => x.id === m)?.label ?? m;

/**
 * Estilo del <video> según el modo y el tamaño real de la pantalla.
 * "auto": si el vídeo y la pantalla tienen casi la misma proporción (≤ 12 % de diferencia,
 * p. ej. 16:9 en una TV o un monitor) rellena sin bandas negras; si no (vídeo 16:9 en un
 * teléfono vertical, 4:3 en una TV…) lo muestra completo sin recortar.
 */
export function videoStyle(mode: FitMode, screenW: number, screenH: number, videoW: number, videoH: number): React.CSSProperties {
  const full: React.CSSProperties = { position: "absolute", inset: 0, width: "100%", height: "100%" };
  if (mode === "16:9" || mode === "4:3") {
    const r = mode === "16:9" ? 16 / 9 : 4 / 3;
    let w = screenW;
    let h = screenW / r;
    if (h > screenH) {
      h = screenH;
      w = screenH * r;
    }
    return { position: "absolute", left: (screenW - w) / 2, top: (screenH - h) / 2, width: w, height: h, objectFit: "fill" };
  }
  if (mode === "auto") {
    if (!videoW || !videoH || !screenW || !screenH) return { ...full, objectFit: "contain" };
    const diff = Math.abs(videoW / videoH - screenW / screenH) / (screenW / screenH);
    return { ...full, objectFit: diff <= 0.12 ? "cover" : "contain" };
  }
  return { ...full, objectFit: mode };
}

/** Detecta televisores (Fire TV, Android TV, Google TV…) para agrandar la interfaz. */
export function detectDevice(): "tv" | "phone" | "tablet" | "desktop" {
  const ua = navigator.userAgent;
  if (/AFT[A-Z]|Android TV|GoogleTV|BRAVIA|SmartTV|SMART-TV|Tizen|Web0S|AndroidTV|\bTV\b/i.test(ua)) return "tv";
  const coarse = matchMedia("(pointer: coarse)").matches;
  const noPointer = matchMedia("(pointer: none)").matches;
  const minSide = Math.min(screen.width, screen.height);
  if (/Android/i.test(ua) && noPointer) return "tv"; // TV con mando, sin pantalla táctil
  if (coarse) return minSide >= 600 ? "tablet" : "phone";
  return "desktop";
}

/** Escala de la interfaz según el equipo y el tamaño de pantalla (todo usa rem). */
export function applyUiScale() {
  const device = detectDevice();
  const w = window.innerWidth;
  let px = 16;
  if (device === "tv") px = w >= 1600 ? 22 : 18; // vista a 3 metros
  else if (device === "desktop" && w >= 2400) px = 18; // monitores 4K/1440p con poco escalado
  else if (device === "phone" && w < 360) px = 15; // teléfonos pequeños
  document.documentElement.style.fontSize = `${px}px`;
  document.documentElement.dataset.device = device;
}
