/* Archive Music deck pools by GENRE (same shape as loadConcertPools): "All music" + one pool per genre.
 * Items: the existing Archive Music channels (genre from musicGenre.ts) + the 301 @only2try VA albums (genre `g` in the manifest).
 * Track keys stay `<archiveId>::<partNo>`. Durations: only REAL lengths are kept; estimated ones stay undefined, so a pool with
 * estimated albums is Shuffle-only (never a fake clock). Loaded on demand (the albums manifest is 1.8 MB). */
import { buildMusicPools } from './scheduleCatalog.ts';
import { genreForName, type MusicGenre } from './musicGenre.ts';
import type { SchedItem, SchedPool, SchedTrack } from './roundRobinSchedule.ts';
import { onAirSongGenreItems, type OnAirSongRow } from './onAirSongPools.ts';

const MAX_TRACKS = 300;
const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const segs = (p: string): string => p.split('/').map(encodeURIComponent).join('/');
const baseName = (f: string): string => f.split('/').pop()!.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/^\d+\s*[.\-)]\s*/, '').trim() || f;

export const GENRE_LABEL: Record<MusicGenre, string> = {
  easy: 'Chill, Lounge & Relax', rock: 'Rock & Metal', pop: 'Pop & Hits', hits: 'Pop & Hits', jazz: 'Jazz, Blues & Soul', dance: 'House & Dance',
  disco: 'Disco & Italo', country: 'Country & Folk', classical: 'Classical & Instrumental', soundtrack: 'Soundtracks', love: 'Love & Romance',
  live: 'Oldies & Live', oldies: 'Oldies & Live', default: 'More Music',
};

import { SACRED_GENRE, ITEM_GENRE_OVERRIDE, isSacredFile } from './sacredMusic.ts';
export { SACRED_GENRE };
export const isSacredTrack = (t: Pick<SchedTrack, 'title' | 'src'>): boolean => {
  let f = t.src; try { f = decodeURIComponent(t.src); } catch { /* keep raw */ }
  return isSacredFile(`${t.title} ${f.replace(/^\/download\/[^/]+\//, '')}`);   // the FILE path only: the item's own name is not evidence
};

interface Album { i: string; t: string; g?: string; tr: [string, number, number, number][] }

/** Dedupe sidecar (src/data/musicDedupe.json): archive id -> filenames that pools must not play. Albums themselves are never changed. */
export type DedupeSkip = Readonly<Record<string, readonly string[]>>;
const skipped = (skip: DedupeSkip | undefined, id: string): ReadonlySet<string> | null => (skip?.[id]?.length ? new Set(skip[id]) : null);

export function albumItems(albums: readonly Album[], poolIdFor: (genre: string) => string, skip?: DedupeSkip): { genre: string; item: SchedItem }[] {
  return albums.filter((a) => a?.i && a.tr?.length).map((a) => {
    const genre = a.g || 'Pop & Hits'; const poolId = poolIdFor(genre);
    const skipSet = skipped(skip, a.i);
    const files = a.tr.slice(0, MAX_TRACKS).map((t, i) => ({ t, i })).filter(({ t }) => !skipSet?.has(t[0]));   // part numbers stay the track's real position
    const tracks: SchedTrack[] = files.map(({ t: [f, , d, est], i }) => ({ programId: `${a.i}::${i + 1}`, archiveId: a.i, partNo: i + 1, bank: 'music', poolId,
      channelId: `music-pool-${slug(genre)}`, guideId: 'audio-podcasts', title: baseName(f), subtitle: a.t,
      src: `/download/${encodeURIComponent(a.i)}/${segs(f)}`, durationSeconds: est ? undefined : d }));
    return { genre, item: { id: a.i, tracks } };
  });
}

export interface ExtraGenreItem { genre: string; item: SchedItem; seasonal?: boolean }

export function groupByGenre(channelPools: readonly SchedPool[], albums: readonly Album[], skip?: DedupeSkip, extra: readonly ExtraGenreItem[] = []): SchedPool[] {
  const byGenre = new Map<string, SchedItem[]>();
  const poolId = (g: string): string => `music-genre-${slug(g)}`;
  const put = (g: string, it: SchedItem): void => { const l = byGenre.get(g) ?? []; l.push(it); byGenre.set(g, l); };
  const add = (g: string, it: SchedItem): void => {
    const sacred = it.tracks.filter(isSacredTrack);
    if (!sacred.length || g === SACRED_GENRE) { put(g, it); return; }
    const sg = poolId(SACRED_GENRE);
    put(SACRED_GENRE, { id: `${it.id}#sacred`, tracks: sacred.map((t) => ({ ...t, poolId: sg, channelId: `music-pool-${slug(SACRED_GENRE)}` })) });
    const rest = it.tracks.filter((t) => !isSacredTrack(t)); if (rest.length) put(g, { ...it, tracks: rest });
  };
  for (const p of channelPools) {
    for (const it of p.items) { const g = ITEM_GENRE_OVERRIDE[it.id] ?? GENRE_LABEL[genreForName(p.label)]; add(g, { ...it, tracks: it.tracks.map((t) => ({ ...t, poolId: poolId(g) })) }); }
  }
  for (const { genre, item } of albumItems(albums, poolId, skip)) if (item.tracks.length) add(genre, item);
  const outOfAll = new Set<SchedItem>();                                   // seasonal items (Halloween) live in their genre but never in "All music"
  for (const { genre, item, seasonal } of extra) { add(genre, item); if (seasonal) outOfAll.add(item); }
  const genres: SchedPool[] = [...byGenre.entries()].filter(([, items]) => items.length).map(([g, items]) => ({ id: poolId(g), label: g, bank: 'music' as const, items }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const all = genres.filter((p) => p.label !== SACRED_GENRE).flatMap((p) => p.items).filter((it) => !outOfAll.has(it));   // sacred choral music never blends into All music
  return [{ id: 'music-all', label: 'All music', bank: 'music', items: all }, ...genres];
}

export async function loadMusicPools(now: number = Date.now()): Promise<SchedPool[]> {
  const [mod, dd, dj] = await Promise.all([import('../data/musicAlbumsManifest.json'), import('../data/musicDedupe.json'), import('./djLucasPools.ts').then((m) => m.loadDjLucasGenreItems(now))]);
  const songs = (await import('../data/onAirSongs.json')).default as unknown as OnAirSongRow[];
  return groupByGenre(buildMusicPools(), (mod.default as unknown as { albums: Album[] }).albums ?? [], (dd.default as unknown as { skip: DedupeSkip }).skip, [...dj, ...onAirSongGenreItems(songs)]);
}
