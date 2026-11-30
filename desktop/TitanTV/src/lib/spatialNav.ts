// Navegación con flechas para mando a distancia (Fire TV / Android TV) y teclado.
//
// Algoritmo (como el de Android TV / la especificación CSS Spatial Navigation):
//  1. Candidatos: elementos enfocables visibles dentro de la capa superior (reproductor, ficha…).
//  2. Sólo cuentan los que están realmente en la dirección pulsada, medidos por los BORDES
//     (no por el centro), para que en cuadrículas y listas se elija el vecino correcto.
//  3. Se prefieren los que están "en línea" (se solapan en el eje perpendicular): ↓ va al de
//     justo debajo, → al de justo al lado. Si no hay ninguno en línea se acepta el más cercano.
//  4. Al entrar en un grupo (barra lateral, lista de categorías, lista de canales…) el foco
//     vuelve al último elemento usado en ese grupo o al activo (p. ej. la sección actual).
//  5. Desplazamiento instantáneo (sin animación): en Fire TV la animación "smooth" hacía que
//     las pulsaciones rápidas midieran posiciones a medio camino y el foco saltara mal.

const SELECTOR =
  'button:not([disabled]), a[href], input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [data-focusable], [tabindex]:not([tabindex="-1"])';

type Dir = "up" | "down" | "left" | "right";
const KEY_DIR: Record<string, Dir> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

/** Último elemento con foco de cada grupo [data-nav-group]. */
const memory = new WeakMap<Element, HTMLElement>();
let lastMoveAt = 0;
let lastRect: DOMRect | null = null;
/** Registro de teclas en la consola (logcat en Android) para diagnosticar el mando. */
const debugKeys = /Android/i.test(navigator.userAgent);
/** true mientras se use mando/teclado (para no robar el foco en pantallas táctiles). */
export let usingKeys = false;

function scope(): HTMLElement | Document {
  // Si hay un diálogo/reproductor abierto, la navegación se queda dentro.
  const layers = document.querySelectorAll<HTMLElement>("[data-nav-layer]");
  return layers.length ? layers[layers.length - 1] : document;
}

function navigable(el: HTMLElement): boolean {
  if (el.closest("[inert],[data-nav-skip]")) return false;
  if (el.hasAttribute("data-nav-tv-skip") && document.documentElement.dataset.device === "tv") return false;
  const r = el.getBoundingClientRect();
  return r.width > 1 && r.height > 1;
}

function candidates(root: HTMLElement | Document, except?: Element | null): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(SELECTOR)).filter((el) => el !== except && navigable(el));
}

const isTextField = (el: Element | null): el is HTMLInputElement | HTMLTextAreaElement =>
  !!el &&
  (el.tagName === "TEXTAREA" ||
    (el.tagName === "INPUT" && !["range", "checkbox", "radio", "button", "submit", "color", "file"].includes((el as HTMLInputElement).type)));

function groupOf(el: Element | null): HTMLElement | null {
  return (el?.closest("[data-nav-group]") as HTMLElement | null) ?? null;
}

/** Zona principal: barra lateral, contenido o (null) barra superior / capa. */
function areaOf(el: Element | null): Element | null {
  return el?.closest('[data-nav-group="sidebar"],[data-nav-group="main"]') ?? null;
}

/** Elige el mejor vecino de `from` en la dirección `dir`. */
function pick(from: DOMRect, dir: Dir, els: HTMLElement[], own?: Element | null): HTMLElement | null {
  const { inLine, offLine, inScore, offScore } = rank(from, dir, els, own);
  // Un candidato fuera de línea sólo gana si el que está en línea queda mucho más lejos.
  if (inLine && offLine && offScore * 2.5 < inScore) return offLine;
  return inLine ?? offLine;
}

/** `own`: lista del elemento actual; sólo dentro de ella se puede ir a elementos ocultos (desplazando). */
function rank(from: DOMRect, dir: Dir, els: HTMLElement[], own?: Element | null, onlyInLine = false) {
  const horiz = dir === "left" || dir === "right";
  const acx = from.left + from.width / 2;
  const acy = from.top + from.height / 2;
  const maxOff = Math.max(window.innerHeight, window.innerWidth) * 0.6;
  // Rectángulo visible de cada lista con desplazamiento (para descartar elementos ocultos).
  const clip = new Map<Element, DOMRect>();
  const hiddenInList = (el: HTMLElement, r: DOMRect) => {
    const g = el.closest("[data-nav-group]");
    if (!g) return r.bottom < 0 || r.top > window.innerHeight;
    let gr = clip.get(g);
    if (!gr) clip.set(g, (gr = g.getBoundingClientRect()));
    return r.bottom < gr.top + 4 || r.top > gr.bottom - 4 || r.right < gr.left + 4 || r.left > gr.right - 4;
  };

  type Hit = { el: HTMLElement; gap: number; inLine: boolean; score: number };
  const hits: Hit[] = [];
  for (const el of els) {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    // ¿Está en la dirección pulsada? (borde y centro más allá de los del actual)
    let gap: number;
    if (dir === "right") {
      if (r.right <= from.right + 1 || cx <= acx + 1) continue;
      gap = Math.max(0, r.left - from.right);
    } else if (dir === "left") {
      if (r.left >= from.left - 1 || cx >= acx - 1) continue;
      gap = Math.max(0, from.left - r.right);
    } else if (dir === "down") {
      if (r.bottom <= from.bottom + 1 || cy <= acy + 1) continue;
      gap = Math.max(0, r.top - from.bottom);
    } else {
      if (r.top >= from.top - 1 || cy >= acy - 1) continue;
      gap = Math.max(0, from.top - r.bottom);
    }
    // Solapamiento en el eje perpendicular
    const overlap = horiz ? Math.min(r.bottom, from.bottom) - Math.max(r.top, from.top) : Math.min(r.right, from.right) - Math.max(r.left, from.left);
    const centerOff = horiz ? Math.abs(cy - acy) : Math.abs(cx - acx);
    const hidden = hiddenInList(el, r);
    if (overlap > 2) {
      if (hidden && own !== undefined && el.closest("[data-nav-group]") !== own) continue;
      hits.push({ el, gap, inLine: true, score: gap + centerOff * 0.15 });
    } else {
      if (onlyInLine) continue;
      // Fuera de línea sólo cuentan los que se ven (no los ocultos dentro de una lista).
      if (hidden && (own === undefined || el.closest("[data-nav-group]") !== own)) continue;
      const perpGap = horiz ? Math.max(0, r.top - from.bottom, from.top - r.bottom) : Math.max(0, r.left - from.right, from.left - r.right);
      if (perpGap > maxOff) continue;
      hits.push({ el, gap, inLine: false, score: gap + perpGap * 3 + centerOff * 0.2 });
    }
  }

  // ↑/↓: primero la fila siguiente (aunque el elemento esté a un lado, p. ej. un interruptor a
  // la derecha en Ajustes), en vez de saltar varias filas para encontrar uno justo debajo.
  let pool = hits;
  if (!horiz && hits.length) {
    const minGap = Math.min(...hits.map((h) => h.gap));
    const tol = Math.max(24, Math.min(from.height, 80) * 0.6);
    pool = hits.filter((h) => h.gap <= minGap + tol);
  }
  let inLine: HTMLElement | null = null;
  let offLine: HTMLElement | null = null;
  let inScore = Infinity;
  let offScore = Infinity;
  for (const h of pool) {
    if (h.inLine) {
      if (h.score < inScore) (inScore = h.score), (inLine = h.el);
    } else if (h.score < offScore) (offScore = h.score), (offLine = h.el);
  }
  return { inLine, offLine, inScore, offScore };
}

function nearOffLine(from: DOMRect, dir: Dir, els: HTMLElement[], own: Element | null): HTMLElement | null {
  const { offLine } = rank(from, dir, els, own);
  if (!offLine) return null;
  const r = offLine.getBoundingClientRect();
  const perp = Math.max(0, r.top - from.bottom, from.top - r.bottom);
  return perp <= Math.max(from.height, 48) ? offLine : null;
}

function scrollToFocus(el: HTMLElement) {
  el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" as ScrollBehavior });
}

export function focusEl(el: HTMLElement | null | undefined): boolean {
  if (!el) return false;
  el.focus({ preventScroll: true });
  scrollToFocus(el);
  return document.activeElement === el;
}

/** Primer elemento útil de un contenedor (evita campos de texto para no abrir el teclado). */
export function firstFocusable(root: ParentNode | null | undefined): HTMLElement | null {
  if (!root) return null;
  const auto = root.querySelector<HTMLElement>("[data-nav-autofocus]");
  if (auto && navigable(auto)) return auto;
  const els = candidates(root as HTMLElement);
  const vh = window.innerHeight;
  const onScreen = els.filter((e) => {
    const r = e.getBoundingClientRect();
    return r.bottom > 0 && r.top < vh;
  });
  const list = onScreen.length ? onScreen : els;
  return list.find((e) => !isTextField(e) && e.tagName !== "SELECT") ?? list[0] ?? null;
}

/** Enfoca algo dentro del contenedor si el foco se perdió (cambio de página, cierre de ficha…). */
export function ensureFocus(root: ParentNode | null | undefined) {
  if (!usingKeys && document.documentElement.dataset.device !== "tv") return;
  const a = document.activeElement;
  if (a && a !== document.body && a.isConnected && scope().contains(a)) return;
  focusEl(firstFocusable(root));
}

/** Al entrar en otro grupo, volver al último elemento usado allí o al marcado como activo. */
function rememberedIn(group: HTMLElement): HTMLElement | null {
  const m = memory.get(group);
  if (m && m.isConnected && group.contains(m) && navigable(m)) return m;
  const act = group.querySelector<HTMLElement>('[data-nav-active="true"], [aria-current="page"]');
  return act && navigable(act) ? act : null;
}

function move(dir: Dir, active: HTMLElement): boolean {
  const root = scope();
  const els = candidates(root, active);
  if (!els.length) return false;
  const from = active.getBoundingClientRect();
  const area = areaOf(active);
  const same = els.filter((e) => areaOf(e) === area);
  const other = els.filter((e) => areaOf(e) !== area);
  let best: HTMLElement | null;
  const own = active.closest("[data-nav-group]");
  if (dir === "up" || dir === "down") {
    // ↑/↓ se quedan en la misma zona (no saltar del contenido a la barra lateral);
    // sólo se sale a otra zona si hay algo justo encima/debajo (p. ej. la barra superior).
    best = pick(from, dir, same, own) ?? rank(from, dir, other, own, true).inLine;
    if (!best && !area) best = pick(from, dir, other, own); // desde la barra superior hacia abajo
  } else {
    // ←/→: primero el vecino en la misma fila; si no hay, cruzar de zona
    // (barra lateral ↔ contenido, nunca a la barra superior salvo que esté en la misma fila);
    // y por último cualquier cosa cercana de la misma zona.
    best =
      rank(from, dir, same, own).inLine ??
      rank(from, dir, other, own, true).inLine ??
      pick(from, dir, other.filter((e) => areaOf(e)), own) ??
      // En la misma zona, fuera de la fila sólo si está cerca (nunca cruzar media pantalla
      // hasta "Volver" en el reproductor, por ejemplo).
      nearOffLine(from, dir, same, own);
  }
  if (!best) return false;
  const fromG = groupOf(active);
  const to = groupOf(best);
  // Sólo al cruzar de lado (barra lateral ↔ contenido, categorías ↔ canales).
  if ((dir === "left" || dir === "right") && to && to !== fromG && !to.contains(active)) {
    const back = rememberedIn(to);
    if (back) best = back;
  }
  return focusEl(best);
}

export function installSpatialNav(): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (debugKeys) console.info(`[TitanKeys-JS] key=${e.key} code=${e.keyCode} foco=${(document.activeElement as HTMLElement | null)?.tagName ?? "-"} pagFoco=${document.hasFocus()}`);
    if (e.defaultPrevented) return;
    const dir = KEY_DIR[e.key];
    const active = document.activeElement as HTMLElement | null;

    // OK / centro del mando sobre elementos que no son botones nativos
    // "Select" (OK del mando enviado por Android) también pulsa botones y enlaces normales.
    if (e.key === "Select" && active && active !== document.body && active.matches("button, a, [role='button'], [data-focusable]") && !active.matches("input, select, textarea")) {
      e.preventDefault();
      active.click();
      return;
    }
    if (e.key === "Enter" && active?.matches("[data-focusable]:not(button):not(a):not(input):not(select)")) {
      e.preventDefault();
      active.click();
      return;
    }
    if (!dir) return;
    usingKeys = true;
    if (active?.closest("[data-nav-ignore]")) return;
    // Los controles select abren su selector nativo en Android TV; conservar sus flechas.
    if (active?.tagName === "SELECT") return;

    // Campos de texto: ←/→ mueven el cursor; sólo salen del campo en los extremos.
    if (isTextField(active)) {
      if (dir === "left" || dir === "right") {
        const v = active.value ?? "";
        let s: number | null = null;
        let t: number | null = null;
        try {
          s = active.selectionStart;
          t = active.selectionEnd;
        } catch {
          /* type=number/email no exponen el cursor */
        }
        if (s != null && t != null) {
          if (s !== t) return;
          if (dir === "left" && s > 0) return;
          if (dir === "right" && s < v.length) return;
        }
      }
    }
    // Barra de progreso: ←/→ la mueven (lo gestiona el reproductor); ↑/↓ salen.
    if (active?.tagName === "INPUT" && (active as HTMLInputElement).type === "range" && (dir === "left" || dir === "right")) return;

    // Siempre consumir la flecha: si no, el WebView de Android mueve el foco o desplaza la
    // página por su cuenta y el foco "salta" a sitios inesperados.
    e.preventDefault();

    const now = performance.now();
    if (e.repeat && now - lastMoveAt < 55) return; // tecla mantenida: ritmo constante y fluido
    lastMoveAt = now;

    const root = scope();
    if (!active || active === document.body || !active.isConnected || !root.contains(active)) {
      // Foco perdido: continuar cerca de donde estaba, o en el contenido principal.
      const els = candidates(root);
      let target: HTMLElement | null = null;
      if (lastRect) target = pick(lastRect, dir, els);
      if (!target) {
        const main = root === document ? document.querySelector("main") : root;
        target = firstFocusable(main) ?? els[0] ?? null;
      }
      focusEl(target);
      return;
    }
    move(dir, active);
  };

  const onFocusIn = (e: FocusEvent) => {
    const t = e.target as HTMLElement;
    if (!(t instanceof HTMLElement)) return;
    lastRect = t.getBoundingClientRect();
    let g = groupOf(t);
    while (g) {
      memory.set(g, t);
      g = groupOf(g.parentElement);
    }
  };
  const onPointer = () => (usingKeys = false);

  window.addEventListener("keydown", onKey);
  document.addEventListener("focusin", onFocusIn);
  window.addEventListener("pointerdown", onPointer, { passive: true });
  return () => {
    window.removeEventListener("keydown", onKey);
    document.removeEventListener("focusin", onFocusIn);
    window.removeEventListener("pointerdown", onPointer);
  };
}

/** Guarda el foco al abrir una capa (reproductor, ficha) y lo devuelve al cerrarla. */
export function captureFocus(): () => void {
  const prev = document.activeElement as HTMLElement | null;
  const key = prev?.closest<HTMLElement>("[data-nav-key]")?.dataset.navKey;
  return () => {
    const restore = () => {
      const a = document.activeElement;
      if (a && a !== document.body && a.isConnected && !a.closest("[data-nav-layer]")) return;
      // Si la lista se volvió a pintar, buscar la misma tarjeta/canal por su clave.
      const again = key ? document.querySelector<HTMLElement>(`[data-nav-key="${CSS.escape(key)}"]`) : null;
      const target = prev && prev.isConnected && navigable(prev) ? prev : again && navigable(again) ? again : null;
      if (target) focusEl(target);
      else ensureFocus(document.querySelector("main"));
    };
    requestAnimationFrame(restore);
    window.setTimeout(restore, 250); // por si la página tarda en repintarse
  };
}
