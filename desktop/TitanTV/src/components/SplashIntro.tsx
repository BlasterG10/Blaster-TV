import { useEffect, useRef, useState } from "react";

// Presentación animada del logo al abrir Titan TV (misma animación que el vídeo del logo).
// Dura ~4,6 s; cualquier tecla del mando, clic o toque la salta.
const DUR = 4.3;
const FADE = 0.35;

const SVG = `
<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" width="100%" height="100%">
<defs>
  <linearGradient id="ti-auU" gradientUnits="userSpaceOnUse" x1="74" y1="70" x2="438" y2="442">
    <stop offset="0" stop-color="#66F0D2"/><stop offset=".48" stop-color="#46B9F5"/><stop offset="1" stop-color="#7566FF"/>
  </linearGradient>
  <linearGradient id="ti-auT" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="900" y2="0">
    <stop offset="0" stop-color="#66F0D2"/><stop offset=".5" stop-color="#46B9F5"/><stop offset="1" stop-color="#7566FF"/>
  </linearGradient>
  <linearGradient id="ti-silver" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#FFFFFF"/><stop offset=".55" stop-color="#DDEBFF"/><stop offset="1" stop-color="#8FB4E6"/>
  </linearGradient>
  <radialGradient id="ti-bg" cx="50%" cy="46%" r="60%">
    <stop offset="0" stop-color="#16406A" stop-opacity=".85"/><stop offset=".55" stop-color="#0B1A2C" stop-opacity=".5"/><stop offset="1" stop-color="#05090F" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="ti-shine" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
  </linearGradient>
  <filter id="ti-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="18" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="ti-tglow" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur in="SourceAlpha" stdDeviation="10" result="b"/><feFlood flood-color="#46B9F5" flood-opacity=".55"/><feComposite in2="b" operator="in" result="g"/><feMerge><feMergeNode in="g"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <clipPath id="ti-scrclip"><rect x="122" y="149" width="268" height="203" rx="38"/></clipPath>
  <clipPath id="ti-textclip"><rect data-id="tcr" x="0" y="0" width="1920" height="1080"/></clipPath>
</defs>
<rect width="1920" height="1080" fill="#05090F"/>
<ellipse data-id="halo" cx="960" cy="520" rx="900" ry="620" fill="url(#ti-bg)"/>
<g data-id="particles"></g>
<line data-id="sweep" x1="0" y1="540" x2="1920" y2="540" stroke="url(#ti-auT)" stroke-width="3" stroke-linecap="round"/>
<g data-id="logo"><g filter="url(#ti-glow)">
  <path data-id="ant" pathLength="1" d="M171 93 256 50l85 43" stroke="url(#ti-auU)" stroke-linecap="round" stroke-linejoin="round" stroke-width="13" fill="none"/>
  <rect data-id="scrFill" x="105" y="132" width="302" height="237" rx="52" fill="#0D1725"/>
  <rect data-id="scr" pathLength="1" x="105" y="132" width="302" height="237" rx="52" fill="none" stroke="url(#ti-auU)" stroke-width="13"/>
  <rect data-id="inner" x="122" y="149" width="268" height="203" rx="38" fill="#0A111C"/>
  <g clip-path="url(#ti-scrclip)">
    <path data-id="tH" d="M122 218h93" stroke="url(#ti-auU)" stroke-linecap="round" stroke-width="25"/>
    <path data-id="tV" d="M168 218v86" stroke="url(#ti-auU)" stroke-linecap="round" stroke-width="25"/>
    <path data-id="play" d="m242 196 92 54-92 54V196Z" fill="url(#ti-auU)"/>
  </g>
  <path data-id="base" pathLength="1" d="M197 405h118" stroke="url(#ti-auU)" stroke-linecap="round" stroke-width="15" fill="none"/>
  <path data-id="legs" pathLength="1" d="M225 381v24m62-24v24" stroke="url(#ti-auU)" stroke-linecap="round" stroke-width="13" fill="none"/>
</g></g>
<g data-id="wordwrap" filter="url(#ti-tglow)" clip-path="url(#ti-textclip)"><g data-id="word"></g></g>
<text data-id="tag" font-family="Titan Display" font-size="32" fill="#9FB4CC" letter-spacing="10">TU TV, SIN ESPERAS</text>
<rect data-id="shineR" x="0" y="0" width="200" height="200" fill="url(#ti-shine)" transform="skewX(-20)" opacity="0"/>
</svg>`;

const NS = "http://www.w3.org/2000/svg";
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const eOut = (x: number) => 1 - Math.pow(1 - x, 3);
const eInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const eBack = (x: number) => {
  const c1 = 1.9;
  return 1 + (c1 + 1) * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};
const eElastic = (x: number) => (x === 0 ? 0 : x === 1 ? 1 : Math.pow(2, -10 * x) * Math.sin(((x * 10 - 0.75) * (2 * Math.PI)) / 3) + 1);
const lerp = (a: number, b: number, x: number) => a + (b - a) * x;

function makeRenderer(root: HTMLElement) {
  root.innerHTML = SVG;
  const q = (id: string) => root.querySelector(`[data-id="${id}"]`) as SVGElement;
  const set = (el: Element, k: string, v: string | number) => el.setAttribute(k, String(v));
  const FS = 170, GAP = 10, LOGO = 500, SP = 0.04;
  const word = q("word");
  const els: ({ el: SVGTextElement; x: number } | null)[] = [];
  let x = 0;
  ["T", "I", "T", "A", "N", " ", "T", "V"].forEach((ch, i) => {
    if (ch === " ") {
      x += FS * 0.28;
      els.push(null);
      return;
    }
    const t = document.createElementNS(NS, "text");
    t.textContent = ch;
    set(t, "font-size", FS);
    set(t, "font-family", "Titan Display");
    set(t, "fill", i >= 6 ? "url(#ti-auT)" : "url(#ti-silver)");
    set(t, "stroke", i >= 6 ? "#9FE9FF" : "#46B9F5");
    set(t, "stroke-width", 1.5);
    set(t, "stroke-opacity", 0.5);
    set(t, "paint-order", "stroke");
    word.appendChild(t);
    const w = t.getBBox().width;
    els.push({ el: t, x });
    x += w + FS * SP;
  });
  const wordW = x;
  const left = (1920 - (LOGO + GAP + wordW)) / 2;
  const wordX = left + LOGO + GAP;
  const baseY = 540 + FS * 0.35;
  const auT = root.querySelector("#ti-auT")!;
  set(auT, "x1", wordX);
  set(auT, "x2", wordX + wordW);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647), seed / 2147483647);
  const parts = Array.from({ length: 50 }, (_, i) => {
    const c = document.createElementNS(NS, "circle");
    set(c, "fill", ["#66F0D2", "#46B9F5", "#7566FF"][i % 3]);
    q("particles").appendChild(c);
    return { c, a: rnd() * Math.PI * 2, r: 200 + rnd() * 700, sz: 1 + rnd() * 3, sp: 0.3 + rnd() };
  });
  const draw = (t: number, id: string, a: number, b: number) => {
    const p = eInOut(seg(t, a, b));
    const e = q(id);
    set(e, "stroke-dasharray", "1 1");
    set(e, "stroke-dashoffset", 1 - p);
    set(e, "opacity", p > 0 ? 1 : 0);
  };
  return (t: number) => {
    set(q("halo"), "opacity", eOut(seg(t, 0, 1.2)) * (0.85 + 0.15 * Math.sin(t * 2)));
    const sw = seg(t, 0.05, 0.8);
    set(q("sweep"), "x1", lerp(960, -200, eOut(sw)));
    set(q("sweep"), "x2", lerp(960, 2120, eOut(sw)));
    set(q("sweep"), "opacity", sw <= 0 ? 0 : 1 - seg(t, 0.55, 1.0));
    const po = seg(t, 0.1, 0.5) * (1 - seg(t, 1.6, 2.4)) * 0.8;
    for (const p of parts) {
      const a = p.a + t * 0.25 * p.sp;
      const r = lerp(p.r, 60, eInOut(seg(t, 0.2, 1.6))) + (t > 1.6 ? (t - 1.6) * 120 * p.sp : 0);
      set(p.c, "cx", 960 + Math.cos(a) * r * 1.4);
      set(p.c, "cy", 540 + Math.sin(a) * r * 0.8);
      set(p.c, "r", p.sz);
      set(p.c, "opacity", po);
    }
    const cx = lerp(960, left + LOGO / 2, eInOut(seg(t, 2.35, 3.15)));
    const sc = (LOGO / 512) * lerp(0.55, 1, eBack(seg(t, 0.35, 1.25)));
    set(q("logo"), "transform", `translate(${cx},540) scale(${sc}) translate(-256,-245)`);
    draw(t, "scr", 0.35, 1.3);
    set(q("scrFill"), "opacity", seg(t, 0.9, 1.4));
    set(q("inner"), "opacity", seg(t, 0.9, 1.4));
    draw(t, "ant", 1.05, 1.55);
    draw(t, "base", 1.75, 2.15);
    draw(t, "legs", 1.6, 2.0);
    set(q("tH"), "transform", `translate(${lerp(-140, 0, eBack(seg(t, 1.25, 1.7)))},0)`);
    set(q("tH"), "opacity", seg(t, 1.25, 1.4));
    set(q("tV"), "transform", `translate(0,${lerp(-120, 0, eElastic(seg(t, 1.45, 2.2)))})`);
    set(q("tV"), "opacity", seg(t, 1.45, 1.55));
    const pl = eBack(seg(t, 1.7, 2.25));
    set(q("play"), "transform", `translate(288,250) rotate(${lerp(-120, 0, pl)}) scale(${pl}) translate(-288,-250)`);
    const track = eOut(seg(t, 2.7, 3.6));
    els.forEach((o, i) => {
      if (!o) return;
      const k = seg(t, 2.7 + i * 0.07, 3.25 + i * 0.07);
      set(o.el, "x", wordX + o.x + lerp(FS * 0.12 * i, 0, track));
      set(o.el, "y", lerp(baseY + FS * 1.05, baseY, eBack(k)));
      set(o.el, "opacity", k > 0 ? 1 : 0);
    });
    const tcr = q("tcr");
    set(tcr, "x", wordX - 40);
    set(tcr, "height", baseY + FS * 0.05);
    set(tcr, "width", wordW + 400);
    const tg = eOut(seg(t, 3.55, 4.2));
    set(q("tag"), "x", wordX + 6);
    set(q("tag"), "y", baseY + 80 + lerp(20, 0, tg));
    set(q("tag"), "opacity", tg);
    const sh = seg(t, 3.75, 4.3);
    const sr = q("shineR");
    set(sr, "x", lerp(left - 400, wordX + wordW + 400, eInOut(sh)));
    set(sr, "y", baseY - FS * 0.8);
    set(sr, "height", FS * 0.85);
    set(sr, "opacity", sh > 0 && sh < 1 ? 0.28 * Math.sin(Math.PI * sh) : 0);
  };
}

// En Android / Fire TV la presentación la dibuja la app nativa (TitanSplash.kt), fluida aunque la
// página esté cargando. Aquí solo se le avisa de que la primera pantalla ya está pintada.
type SplashNative = { TitanNative?: { appReady?: () => void } };
const nativeSplash = (): boolean => typeof (window as unknown as SplashNative).TitanNative?.appReady === "function";

export function SplashIntro() {
  const native = nativeSplash();
  useEffect(() => {
    if (!native) return;
    // Dos fotogramas: React ya montó y el navegador pintó la primera pantalla.
    const r = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        try {
          (window as unknown as SplashNative).TitanNative?.appReady?.();
        } catch {
          /* sin puente */
        }
      }),
    );
    return () => cancelAnimationFrame(r);
  }, [native]);
  if (native) return null;
  return <WebSplash />;
}

function WebSplash() {
  const [show, setShow] = useState(() => {
    try {
      return !sessionStorage.getItem("titan.intro");
    } catch {
      return true;
    }
  });
  const [fading, setFading] = useState(false);
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!show) return;
    try {
      sessionStorage.setItem("titan.intro", "1");
    } catch {
      /* sin almacenamiento */
    }
    let raf = 0;
    let done = false;
    let timer = 0;
    const finish = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      setFading(true);
      timer = window.setTimeout(() => setShow(false), FADE * 1000);
    };
    const skip = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      finish();
    };
    window.addEventListener("keydown", skip, true);
    window.addEventListener("pointerdown", skip, true);
    const safety = window.setTimeout(finish, (DUR + 2.5) * 1000);
    (async () => {
      try {
        await document.fonts.load('100px "Titan Display"');
      } catch {
        /* sigue con la letra del sistema */
      }
      if (done || !host.current) return;
      const render = makeRenderer(host.current);
      const t0 = performance.now();
      const tick = (now: number) => {
        const t = (now - t0) / 1000;
        render(Math.min(t, DUR));
        if (t >= DUR) finish();
        else raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    })();
    return () => {
      done = true;
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      clearTimeout(safety);
      window.removeEventListener("keydown", skip, true);
      window.removeEventListener("pointerdown", skip, true);
    };
  }, [show]);

  if (!show) return null;
  return (
    <div
      ref={host}
      aria-hidden
      className="fixed inset-0 z-[100] bg-[#05090F] transition-opacity"
      style={{ opacity: fading ? 0 : 1, transitionDuration: `${FADE * 1000}ms` }}
    />
  );
}
