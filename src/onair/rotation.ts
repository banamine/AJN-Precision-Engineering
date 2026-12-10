// AJN On Air: day-to-day rotation through a filler pool (Paul Harvey, old-time radio, news).
// No stored state. The shuffle order is fixed by the pool's own contents (sorted by file, shuffled with a fixed seed) and the start point
// moves forward by a fixed step for every calendar day, so a Cloud Run restart, a second instance or a page reload all plan the same day the same way.
// (Cloud Run's disk is wiped on restart, so a cursor file there would reset the rotation; a pure function of the date cannot.)
import { denverMs } from './denverClock';

const hash32 = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Whole days since 1970-01-01 for a Denver broadcast-day key "YYYY-MM-DD". */
export function dayNumber(dateKey: string): number { return Math.floor(denverMs(dateKey, 12, 0) / 86_400_000); }

/** The pool in its fixed shuffled order. Same contents give the same order on every machine. */
export function shuffledPool<T extends { src: string; startSec?: number }>(items: readonly T[], poolKey: string): T[] {
  const a = [...items].sort((x, y) => (x.src + '#' + (x.startSec ?? 0)).localeCompare(y.src + '#' + (y.startSec ?? 0)));
  const rnd = mulberry32(hash32(poolKey));
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Today's order: the fixed shuffle, started `perDay` places further on than yesterday's start. Nothing repeats until the whole pool has been used. */
export function rotatedPool<T extends { src: string; startSec?: number }>(items: readonly T[], poolKey: string, dateKey: string, perDay: number): T[] {
  const a = shuffledPool(items, poolKey);
  if (!a.length) return a;
  const off = ((dayNumber(dateKey) * perDay) % a.length + a.length) % a.length;
  return [...a.slice(off), ...a.slice(0, off)];
}

/** Planned days before a pool of n clips comes round again, at `perDay` clips a day. */
export const daysBeforeRepeat = (n: number, perDay: number): number => (perDay > 0 ? Math.floor(n / perDay) : Infinity);
