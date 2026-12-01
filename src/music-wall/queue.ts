import type { PlayMode, WallTrack } from './types';

export type Rand = () => number;

export function filterTracks(tracks: WallTrack[], genre: string, query: string): WallTrack[] {
  const q = query.trim().toLowerCase();
  return tracks.filter((t) => (genre === 'All' || t.genre === genre) && (!q || `${t.artist} ${t.title}`.toLowerCase().includes(q)));
}

export function genreCounts(tracks: WallTrack[]): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const t of tracks) m.set(t.genre, (m.get(t.genre) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

/** Fisher-Yates. Every id appears exactly once, so a shuffle never repeats until the list is used up. */
export function shuffled(ids: string[], rand: Rand = Math.random): string[] {
  const a = ids.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Build the play order. If firstId is in the list it is placed first so "Up next" stays coherent. */
export function buildOrder(ids: string[], mode: PlayMode, rand: Rand = Math.random, firstId?: string | null): string[] {
  const base = mode === 'shuffle' ? shuffled(ids, rand) : ids.slice();
  if (mode === 'shuffle' && firstId) {
    const i = base.indexOf(firstId);
    if (i > 0) { base.splice(i, 1); base.unshift(firstId); }
  }
  return base;
}

/** Step forward/back. Past the end it wraps; in shuffle mode a wrap reshuffles (never repeating the track just played first). */
export function advance(order: string[], currentId: string | null, dir: 1 | -1, mode: PlayMode, rand: Rand = Math.random): { order: string[]; id: string | null } {
  if (!order.length) return { order, id: null };
  const i = currentId ? order.indexOf(currentId) : -1;
  if (i < 0) return { order, id: dir === 1 ? order[0] : order[order.length - 1] };
  const n = i + dir;
  if (n >= 0 && n < order.length) return { order, id: order[n] };
  if (dir === 1 && mode === 'shuffle' && order.length > 1) {
    let next = shuffled(order, rand);
    if (next[0] === currentId) { const t = next[0]; next[0] = next[1]; next[1] = t; }
    return { order: next, id: next[0] };
  }
  return { order, id: dir === 1 ? order[0] : order[order.length - 1] };
}
