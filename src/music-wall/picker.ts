/* Smart shuffle for the Music Wall. Same rules as On Air (src/onair/musicPicker.ts):
 *  - a song is on cooldown for 3 hours after it plays (it goes to the END of the list, never dropped)
 *  - the same artist can't come up again within the last 8 songs
 *  - no more than 2 songs from the same genre in a row (only matters on the "All" tab)
 * If the rules can't all be met (e.g. a genre with only 3 artists) they are relaxed in that order: genre run first,
 * then artist window (the artist heard longest ago goes next). Nothing is ever skipped or invented. */
import type { WallTrack } from './types';
import type { Rand } from './queue';

export const COOLDOWN_MS = 3 * 3600_000;
export const ARTIST_WINDOW = 8;
export const MAX_SAME_GENRE_RUN = 2;
const STORE_KEY = 'ajn.musicwall.recent';
const STORE_MAX = 400;

export interface PlayedEntry { id: string; artist: string; genre: string; at: number }

export const artistKey = (a: string): string => a.split(',')[0].toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function smartOrder(tracks: WallTrack[], opts: { rand?: Rand; firstId?: string | null; recent?: PlayedEntry[]; now?: number } = {}): string[] {
  const rand = opts.rand ?? Math.random;
  const now = opts.now ?? Date.now();
  const recent = opts.recent ?? [];
  const cooled = new Set(recent.filter((p) => now - p.at < COOLDOWN_MS).map((p) => p.id));

  const all = tracks.slice();
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
  let fresh = all.filter((t) => !cooled.has(t.id));
  let rest = all.filter((t) => cooled.has(t.id));

  const multiGenre = new Set(all.map((t) => t.genre)).size > 1;   // the genre-run rule only means something on the All tab
  const artists: string[] = recent.slice(-ARTIST_WINDOW).map((p) => artistKey(p.artist));
  const genres: string[] = recent.slice(-MAX_SAME_GENRE_RUN).map((p) => p.genre);
  const out: string[] = [];
  const take = (t: WallTrack) => { out.push(t.id); artists.push(artistKey(t.artist)); genres.push(t.genre); };

  if (opts.firstId) {
    const f = all.find((t) => t.id === opts.firstId);
    if (f) { take(f); fresh = fresh.filter((t) => t.id !== f.id); rest = rest.filter((t) => t.id !== f.id); }
  }

  const countOf = (list: WallTrack[]) => { const m = new Map<string, number>(); for (const t of list) m.set(artistKey(t.artist), (m.get(artistKey(t.artist)) ?? 0) + 1); return m; };
  const LOOK = 40;   // look at the next 40 eligible songs (random order) and prefer the artist with the most songs left, so no artist is stranded at the end
  const pick = (list: WallTrack[], counts: Map<string, number>): number => {
    const win = artists.slice(-ARTIST_WINDOW);
    const tail = genres.slice(-MAX_SAME_GENRE_RUN);
    const genreFull = (g: string) => multiGenre && tail.length === MAX_SAME_GENRE_RUN && tail.every((x) => x === g);
    const scan = (ok: (t: WallTrack) => boolean): number => {
      let best = -1, bestN = -1, seen = 0;
      for (let k = 0; k < list.length && seen < LOOK; k++) {
        if (!ok(list[k])) continue;
        seen++;
        const c = counts.get(artistKey(list[k].artist)) ?? 0;
        if (c > bestN) { best = k; bestN = c; }
      }
      return best;
    };
    let i = scan((t) => !win.includes(artistKey(t.artist)) && !genreFull(t.genre));
    if (i >= 0) return i;
    i = scan((t) => !win.includes(artistKey(t.artist)));
    if (i >= 0) return i;
    let best = 0, bestAge = -1;                      // everything repeats an artist: take the one heard longest ago
    list.forEach((t, k) => { const age = win.length - win.lastIndexOf(artistKey(t.artist)); if (age > bestAge) { bestAge = age; best = k; } });
    return best;
  };

  const counts = countOf(fresh); const restCounts = countOf(rest);
  while (fresh.length || rest.length) {
    const useFresh = fresh.length > 0;
    const list = useFresh ? fresh : rest; const cm = useFresh ? counts : restCounts;
    const i = pick(list, cm);
    const k = artistKey(list[i].artist); cm.set(k, (cm.get(k) ?? 1) - 1);
    take(list[i]); list.splice(i, 1);
  }
  return out;
}

export function loadRecent(): PlayedEntry[] {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    const a: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(a) ? (a as PlayedEntry[]).filter((p) => p && typeof p.id === 'string' && typeof p.at === 'number') : [];
  } catch { return []; }
}

export function recordPlay(t: WallTrack, at: number = Date.now()): void {
  try {
    const list = loadRecent().filter((p) => at - p.at < COOLDOWN_MS * 4);
    list.push({ id: t.id, artist: t.artist, genre: t.genre, at });
    window.localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(-STORE_MAX)));
  } catch { /* storage unavailable: playback is unaffected, cooldown just resets on reload */ }
}
