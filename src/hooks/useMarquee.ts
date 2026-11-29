// Horizontal marquee for short one-line strips (e.g. the On Air NOW / NEXT / LATER row).
// Only scrolls when the content is wider than its box. Pauses on hover/focus. Holds at both ends so the text can be read.
// With prefers-reduced-motion the strip never moves by itself: it stays still and the viewport scrolls by hand (see `reducedMotion`).
import { useEffect, useRef, useState, type RefObject } from "react";

export const MARQUEE_SPEED_PX_S = 40;
export const MARQUEE_HOLD_MS = 2500;

/** Live value of the person's reduced-motion setting (updates if they change it while the page is open). */
export function usePrefersReducedMotion(): boolean {
  const query = "(prefers-reduced-motion: reduce)";
  const [reduced, setReduced] = useState<boolean>(() => typeof window !== "undefined" && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia(query);
    const on = () => setReduced(mq.matches);
    on();
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return reduced;
}

export interface Marquee {
  viewportRef: RefObject<HTMLDivElement | null>;
  trackRef: RefObject<HTMLDivElement | null>;
  reducedMotion: boolean;
  /** True while the track is wider than the viewport (so it either scrolls itself or, with reduced motion, can be scrolled by hand). */
  overflowing: boolean;
  /** Spread onto the viewport element. */
  viewportProps: { onPointerEnter: () => void; onPointerLeave: () => void; onFocus: () => void; onBlur: () => void };
}

/** `contentKey` should change whenever the text changes so the width is measured again. */
export function useMarquee(opts: { enabled?: boolean; contentKey: unknown; speedPxPerSec?: number }): Marquee {
  const enabled = opts.enabled ?? true;
  const speed = opts.speedPxPerSec ?? MARQUEE_SPEED_PX_S;
  const reducedMotion = usePrefersReducedMotion();
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const hoverRef = useRef(false);
  const [overflowing, setOverflowing] = useState(false);

  useEffect(() => {
    const box = viewportRef.current, track = trackRef.current;
    if (!box || !track) return;
    let raf = 0, alive = true, pos = 0, dir: 1 | -1 = 1, holdUntil = 0, last = performance.now(), max = 0;
    const measure = () => {
      max = Math.max(0, track.scrollWidth - box.clientWidth);
      setOverflowing((was) => (was === max > 1 ? was : max > 1));
      if (pos > max) pos = max;
    };
    measure();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    ro?.observe(box); ro?.observe(track);
    const still = !enabled || reducedMotion;
    track.style.transform = "";
    if (still) return () => { ro?.disconnect(); };
    holdUntil = last + MARQUEE_HOLD_MS;
    const tick = (now: number) => {
      if (!alive) return;
      const dt = Math.min(100, now - last); last = now;
      if (max > 1 && !hoverRef.current && now >= holdUntil) {
        pos += dir * (speed * dt) / 1000;
        if (pos >= max) { pos = max; dir = -1; holdUntil = now + MARQUEE_HOLD_MS; }
        else if (pos <= 0) { pos = 0; dir = 1; holdUntil = now + MARQUEE_HOLD_MS; }
        track.style.transform = `translate3d(${-pos}px,0,0)`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { alive = false; cancelAnimationFrame(raf); ro?.disconnect(); track.style.transform = ""; };
  }, [enabled, reducedMotion, speed, opts.contentKey]);

  return {
    viewportRef, trackRef, reducedMotion, overflowing,
    viewportProps: {
      onPointerEnter: () => { hoverRef.current = true; },
      onPointerLeave: () => { hoverRef.current = false; },
      onFocus: () => { hoverRef.current = true; },
      onBlur: () => { hoverRef.current = false; },
    },
  };
}
