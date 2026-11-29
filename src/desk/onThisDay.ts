/* Which Desk stories go first in the On Air "On This Day" panel, in four tiers: (1) the document's month/day is today's, (2) within a week of today
 * (nearest first), (3) the same calendar month, (4) everything else. With a `seed` the month and other tiers are shuffled by a fixed pseudo-random
 * sequence (same seed = same order, so no wall clock and no Math.random) and dealt out one category at a time so neighbours differ. Pure. */
import type { DeskItem } from '../../server/desk';

export const DATE_WINDOW_DAYS = 7;
/** Most stories one pass of the panel carries (the near ones first); a new seed brings a different slice. */
export const MAX_STORIES_PER_CYCLE = 36;
const DAY = 86_400_000;

/** Days between two month/day pairs, ignoring the year (wraps around the new year). */
export function monthDayDistance(aMonth: number, aDay: number, bMonth: number, bDay: number): number {
  const at = (m: number, d: number, y: number) => Date.UTC(y, m - 1, d);
  const a = at(aMonth, aDay, 2001);
  let best = Infinity;
  for (const y of [2000, 2001, 2002]) best = Math.min(best, Math.abs(a - at(bMonth, bDay, y)) / DAY);
  return Math.round(best);
}

export type StoryTier = 'exact' | 'week' | 'month' | 'other';

/** Small deterministic generator (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function seededShuffle<T>(list: readonly T[], seed: number): T[] {
  const out = [...list]; const r = rng(seed);
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
/** Deal out one story per category in turn (categories in name order), each category keeping its own order. */
export function interleaveBy<T>(list: readonly T[], keyOf: (x: T) => string): T[] {
  const by = new Map<string, T[]>();
  for (const x of list) { const k = keyOf(x); by.set(k, [...(by.get(k) ?? []), x]); }
  const queues = [...by.keys()].sort().map((k) => by.get(k)!);
  const out: T[] = [];
  for (let round = 0; queues.some((q) => q.length > round); round++) for (const q of queues) if (q[round]) out.push(q[round]);
  return out;
}
/** Rotation seed: the Denver calendar day plus a 3-hour block, so the order changes through the day and from day to day. */
export function rotationSeed(p: { year: number; month: number; day: number; hour: number }): number {
  return ((p.year * 12 + p.month) * 31 + p.day) * 8 + Math.floor(p.hour / 3);
}

export interface RankedStory { item: DeskItem; exact: boolean; near: boolean; distance: number | null; tier: StoryTier }

/** `today` is a Denver month/day. Story cards only (a lead is required). Without a `seed` the month and other tiers keep their given order. */
export function rankForToday(items: DeskItem[], today: { month: number; day: number }, seed?: number): RankedStory[] {
  const stories = items.filter((i) => i.cardType === 'story' && i.lead);
  const ranked = stories.map((item, idx) => {
    const m = item.docDate?.match(/^\d{4}-(\d{2})-(\d{2})$/);
    const distance = m ? monthDayDistance(Number(m[1]), Number(m[2]), today.month, today.day) : null;
    const tier: StoryTier = distance === null ? 'other' : distance === 0 ? 'exact' : distance <= DATE_WINDOW_DAYS ? 'week' : Number(m![1]) === today.month ? 'month' : 'other';
    return { item, idx, distance, tier };
  });
  const near = ranked.filter((r) => r.tier === 'exact' || r.tier === 'week').sort((a, b) => (a.distance! - b.distance!) || (a.idx - b.idx));
  const later = (t: StoryTier) => { const l = ranked.filter((r) => r.tier === t).sort((a, b) => a.idx - b.idx); return seed === undefined ? l : interleaveBy(seededShuffle(l, seed + (t === 'month' ? 1 : 2)), (r) => r.item.beat); };
  return [...near, ...later('month'), ...later('other')].map((r) => ({ item: r.item, exact: r.tier === 'exact', near: r.tier === 'exact' || r.tier === 'week', distance: r.distance, tier: r.tier }));
}

/** At most `max` stories for one pass, near ones first. */
export const capStories = (ranked: RankedStory[], max: number = MAX_STORIES_PER_CYCLE): RankedStory[] => ranked.slice(0, max);

/** The label under a story: says plainly how it relates to today. Nothing is claimed that the document date does not support. */
export function dateLine(r: RankedStory, year: number | null): string {
  if (r.exact) return `On this day${year ? ` in ${year}` : ''}`;
  if (r.near && r.distance !== null) return `This week${year ? ` in ${year}` : ''}`;
  if (r.tier === 'month') return `This month${year ? ` in ${year}` : ''}`;
  return year ? `From ${year}` : 'Date unknown';
}
