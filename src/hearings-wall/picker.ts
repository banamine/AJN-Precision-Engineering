/* Play order for the Hearings wall.
 * SHUFFLE (default) is a recency-biased shuffle: newer clips tend to come first, but every clip is in the list once.
 * Rules, in this order of importance (relaxed in the reverse order only if they cannot all be met; nothing is dropped):
 *   1. never the same outlet twice in a row
 *   2. no more than 2 clips in a row on the same topic
 *   3. a clip that played in the last 3 hours goes to the END of the list (cooldown), never dropped
 *   4. live streams are listed last
 * NEWEST = strictly newest first (live last), no shuffling. */
import type { HearingClip } from './types';
import { topicOf } from './topic';

export type Rand = () => number;
export const COOLDOWN_MS = 3 * 3600_000;
export const MAX_TOPIC_RUN = 2;
export const HALF_LIFE_DAYS = 3;     // a clip 3 days older is half as likely to be picked early
const LOOK = 12;                      // look at the next 12 eligible clips and prefer the outlet with the most clips left
const STORE_KEY = 'ajn.hearings.recent';
const STORE_MAX = 400;

export interface PlayedEntry { id: string; outlet: string; topic: string; at: number }

const ts = (c: HearingClip): number => { const t = c.published ? Date.parse(c.published) : NaN; return Number.isFinite(t) ? t : 0; };

/** Weight by age: 1 for today, halves every HALF_LIFE_DAYS, never below 0.05 (unknown dates count as old). */
export function recencyWeight(c: HearingClip, now: number): number {
  const t = ts(c);
  if (!t) return 0.05;
  const days = Math.max(0, (now - t) / 86_400_000);
  return Math.max(0.05, Math.pow(0.5, days / HALF_LIFE_DAYS));
}

/** Weighted random permutation (Efraimidis-Spirakis): higher weight tends to come earlier; deterministic given rand. */
export function recencyShuffle(clips: HearingClip[], rand: Rand, now: number): HearingClip[] {
  return clips.map((c) => ({ c, k: Math.pow(Math.max(rand(), 1e-12), 1 / recencyWeight(c, now)) })).sort((a, b) => b.k - a.k).map((x) => x.c);
}

export function newestOrder(clips: HearingClip[]): string[] {
  const clipsFirst = clips.filter((c) => !c.live).sort((a, b) => ts(b) - ts(a) || a.title.localeCompare(b.title));
  return [...clipsFirst, ...clips.filter((c) => c.live)].map((c) => c.id);
}

export function hearingOrder(clips: HearingClip[], opts: { rand?: Rand; firstId?: string | null; recent?: PlayedEntry[]; now?: number } = {}): string[] {
  const rand = opts.rand ?? Math.random;
  const now = opts.now ?? Date.now();
  const recent = opts.recent ?? [];
  const cooled = new Set(recent.filter((p) => now - p.at < COOLDOWN_MS).map((p) => p.id));
  const sorted = recencyShuffle(clips.filter((c) => !c.live), rand, now);
  const liveClips = recencyShuffle(clips.filter((c) => c.live), rand, now);
  let fresh = sorted.filter((c) => !cooled.has(c.id));
  let rest = sorted.filter((c) => cooled.has(c.id));

  const outlets: string[] = recent.slice(-1).map((p) => p.outlet);
  const topics: string[] = recent.slice(-MAX_TOPIC_RUN).map((p) => p.topic);
  const out: string[] = [];
  const take = (c: HearingClip) => { out.push(c.id); outlets.push(c.outlet); topics.push(topicOf(c.title)); };

  if (opts.firstId) {
    const f = clips.find((c) => c.id === opts.firstId && !c.live);
    if (f) { take(f); fresh = fresh.filter((c) => c.id !== f.id); rest = rest.filter((c) => c.id !== f.id); }
  }

  const countOf = (list: HearingClip[]) => { const m = new Map<string, number>(); for (const c of list) m.set(c.outlet, (m.get(c.outlet) ?? 0) + 1); return m; };
  const pick = (list: HearingClip[], counts: Map<string, number>): number => {
    const lastOutlet = outlets[outlets.length - 1];
    const tail = topics.slice(-MAX_TOPIC_RUN);
    const topicFull = (t: string) => tail.length === MAX_TOPIC_RUN && tail.every((x) => x === t);
    const scan = (ok: (c: HearingClip) => boolean): number => {
      let best = -1, bestN = -1, seen = 0;
      for (let k = 0; k < list.length && seen < LOOK; k++) {
        if (!ok(list[k])) continue;
        seen++;
        const n = counts.get(list[k].outlet) ?? 0;
        if (n > bestN) { best = k; bestN = n; }
      }
      return best;
    };
    let i = scan((c) => c.outlet !== lastOutlet && !topicFull(topicOf(c.title)));
    if (i >= 0) return i;
    i = scan((c) => c.outlet !== lastOutlet);        // rule 1 outranks rule 2
    if (i >= 0) return i;
    return 0;                                         // only one outlet left: take the next in recency order
  };

  const counts = countOf(fresh); const restCounts = countOf(rest);
  while (fresh.length || rest.length) {
    const useFresh = fresh.length > 0;
    const list = useFresh ? fresh : rest; const cm = useFresh ? counts : restCounts;
    const i = pick(list, cm);
    cm.set(list[i].outlet, (cm.get(list[i].outlet) ?? 1) - 1);
    take(list[i]); list.splice(i, 1);
  }
  for (const c of liveClips) out.push(c.id);
  return out;
}

export function loadRecent(): PlayedEntry[] {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    const a: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(a) ? (a as PlayedEntry[]).filter((p) => p && typeof p.id === 'string' && typeof p.at === 'number') : [];
  } catch { return []; }
}

export function recordPlay(c: HearingClip, at: number = Date.now()): void {
  try {
    const list = loadRecent().filter((p) => at - p.at < COOLDOWN_MS * 4);
    list.push({ id: c.id, outlet: c.outlet, topic: topicOf(c.title), at });
    window.localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(-STORE_MAX)));
  } catch { /* storage unavailable: playback is unaffected, cooldown just resets on reload */ }
}
