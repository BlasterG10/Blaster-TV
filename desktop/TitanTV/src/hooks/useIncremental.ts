import { useEffect, useRef, useState } from "react";

/** Renderiza listas enormes por tramos (rápido en Fire TV / móviles). */
export function useIncremental<T>(list: T[], step = 120) {
  const [count, setCount] = useState(step);
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => setCount(step), [list, step]);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => {
      if (e[0].isIntersecting) setCount((c) => Math.min(list.length, c + step));
    }, { rootMargin: "800px" });
    io.observe(el);
    return () => io.disconnect();
  }, [list.length, step]);
  return { visible: list.slice(0, count), sentinel, hasMore: count < list.length };
}
