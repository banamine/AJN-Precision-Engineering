import { DECADES, type DecadeId, type KindId, type RetroChannel, type RetroDecade } from './types';

/** Small seeded shuffle (same seed = same order). The seed is the page-open time, so every visit is a new order; it is picking, not data. */
export function shuffled<T>(items: readonly T[], seed: number): T[] {
  const a = items.slice(); let s = (seed >>> 0) || 1;
  const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** channels of a decade that pass the type filter (an empty filter = all) */
export const channelsFor = (d: RetroDecade | undefined, kinds: ReadonlySet<KindId>): RetroChannel[] => (d?.channels ?? []).filter((c) => kinds.size === 0 || kinds.has(c.kind));

/** wrap-around step */
export const stepIndex = (i: number, n: number, dir: 1 | -1): number => (n <= 0 ? 0 : (i + dir + n) % n);

/** keys 1 to 7 -> 1950s ... 2010s, oldest first */
export function decadeForKey(key: string): DecadeId | null { return /^[1-7]$/.test(key) ? DECADES[Number(key) - 1] : null; }
export const decadeIndex = (id: DecadeId): number => DECADES.indexOf(id);

/** A channel plays its clips in a shuffled order and remembers where it was, so switching away and back carries on with the next clip. */
export class ChannelCursor {
  private pos = new Map<string, number>(); private orders = new Map<string, number[]>();
  constructor(private seed: number) {}
  private order(ch: RetroChannel): number[] {
    let o = this.orders.get(ch.id);
    if (!o) { o = shuffled(ch.clips.map((_, i) => i), this.seed + ch.id.length * 977 + [...ch.id].reduce((a, c) => a + c.charCodeAt(0), 0)); this.orders.set(ch.id, o); }
    return o;
  }
  current(ch: RetroChannel) { return ch.clips[this.order(ch)[this.pos.get(ch.id) ?? 0] ?? 0]; }
  advance(ch: RetroChannel) { this.pos.set(ch.id, ((this.pos.get(ch.id) ?? 0) + 1) % Math.max(1, ch.clips.length)); return this.current(ch); }
}
