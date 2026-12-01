import { useCallback, useEffect, useLayoutEffect, useState } from 'react';

export const TICKER_STEPS = [
  { label: 'NORMAL', factor: 1 },
  { label: 'SLOWER', factor: 0.75 },
  { label: 'SLOW', factor: 0.5 },
  { label: 'SLOWER STILL', factor: 0.35 },
  { label: 'SLOWEST', factor: 0.25 },
] as const;

// Stage units (1 unit = 1px at 1920 wide, i.e. the CSS --u) scrolled per second at NORMAL.
export const TICKER_BASE_U_PER_SEC = 44;
const STORAGE_KEY = 'ajn.onair.tickerStep';

function readStep(): number {
  try {
    const n = Number(localStorage.getItem(STORAGE_KEY));
    return Number.isInteger(n) && n >= 0 && n < TICKER_STEPS.length ? n : 0;
  } catch {
    return 0;
  }
}

export function useTickerSpeed(contentKey: string) {
  const [step, setStep] = useState<number>(readStep);
  const [el, setEl] = useState<HTMLSpanElement | null>(null);
  const [secs, setSecs] = useState<number | null>(null);

  const measure = useCallback(() => {
    if (!el) return;
    const u = parseFloat(getComputedStyle(el).fontSize) / 28; // track font-size is calc(28 * var(--u))
    const loopPx = el.offsetWidth / 2; // animation moves -50% of the track
    if (!(u > 0) || !(loopPx > 0)) return;
    const next = loopPx / (TICKER_BASE_U_PER_SEC * u * TICKER_STEPS[step].factor);
    setSecs((prev) => (prev !== null && Math.abs(prev - next) / prev < 0.02 ? prev : next));
  }, [el, step]);

  useLayoutEffect(() => { measure(); }, [measure, contentKey]);

  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    if (el.parentElement) ro.observe(el.parentElement);
    document.fonts?.ready.then(() => measure()).catch(() => {});
    return () => ro.disconnect();
  }, [el, measure]);

  const cycle = useCallback(() => {
    setStep((s) => {
      const n = (s + 1) % TICKER_STEPS.length;
      try { localStorage.setItem(STORAGE_KEY, String(n)); } catch { /* ignore */ }
      return n;
    });
  }, []);

  return { step, label: TICKER_STEPS[step].label, secs, trackRef: setEl, cycle };
}
