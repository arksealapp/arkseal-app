import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Marks every [data-r] inside `root` once it scrolls into view; styles.css moves it. Under reduced motion nothing is ever hidden. */
export function useReveal(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (!e.isIntersecting) return;
      e.target.setAttribute('data-seen', ''); io.unobserve(e.target);
    }), { rootMargin: '0px 0px -10% 0px' });
    root.current?.querySelectorAll('[data-r]:not([data-seen])').forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [root]);
}

/** Writes scroll progress to --k: 0 when the element's top is at `from` of the screen height, 1 at `to`. Unset means finished. */
export function useScrollProgress(ref: RefObject<HTMLElement | null>, from: number, to: number) {
  useLayoutEffect(() => {
    if (still()) return;
    let raf = 0, was = -1;
    const run = () => {
      raf = 0;
      const el = ref.current;
      if (!el) return;
      const k = Math.min(1, Math.max(0, (from - el.getBoundingClientRect().top / innerHeight) / (from - to)));
      if (k !== was) { was = k; el.style.setProperty('--k', k.toFixed(4)); }
    };
    const ask = () => { raf ||= requestAnimationFrame(run); };
    run();
    addEventListener('scroll', ask, { passive: true }); addEventListener('resize', ask);
    return () => { cancelAnimationFrame(raf); removeEventListener('scroll', ask); removeEventListener('resize', ask); };
  }, [ref, from, to]);
}

/** Hex text that settles from left to right. */
export function Decode({ text }: { text: string }) {
  const [shown, setShown] = useState(() => (still() ? text : ''));
  const start = useRef(0);
  useEffect(() => {
    if (still()) { setShown(text); return; }
    let raf = 0; start.current = 0;
    const tick = (now: number) => {
      start.current ||= now;
      const n = Math.floor(((now - start.current) / 1100) * text.length);
      if (n >= text.length) { setShown(text); return; }
      setShown(text.slice(0, n) + Array.from({ length: Math.min(14, text.length - n) }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join(''));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text]);
  return <>{shown}</>;
}
