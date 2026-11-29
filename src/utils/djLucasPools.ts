/* DJ Lucas (@dj_lucas_80_album_) songs, filed into the SAME genre pools as every other music album (no separate DJ Lucas pools, same channel ids, same loader).
 * Rules: tracks flagged x (intro/outro) or listed in musicDedupe.json (duplicates + reviewed skips) never play;  Halloween albums only join their genre in October (Denver)
 * and are never in All music. Big albums are split into chunks of CHUNK tracks so every album gets a fair share of the round-robin, and track keys stay
 * `<archiveId>::<partNo>` (partNo = the track's real position in its Archive item). Only REAL durations are kept (estimated -> undefined -> Shuffle only). */
import type { SchedItem, SchedPool, SchedTrack } from './roundRobinSchedule.ts';
import { cleanArchiveMusicFilename } from './archiveMusicTitle.ts';

export const DJ_LUCAS_CHUNK = 12;
type Tr = [string, number, number, number, string?];
interface PoolDef { id: string; label: string; union?: string[]; seasonalMonth?: number }
interface Album { i: string; t: string; g?: string; pl: string | null; tr: Tr[] }
interface Virtual { id: string; t: string; pl: string; tr: [string, string, number, number, number, string, number][] }
interface Manifest { pools: PoolDef[]; albums: Album[]; virtual: Virtual[] }

const segs = (p: string): string => p.split('/').map(encodeURIComponent).join('/');
/** Display title: "Artist - Title" from the cleaned filename (no track numbers, no +++ tags, no %XX). */
const displayTitle = (f: string): string => { const p = cleanArchiveMusicFilename(f); return p.title ? (p.artist ? `${p.artist} - ${p.title}` : p.title) : f; };
const GENRE_BY_POOL: Record<string, string> = { 'dj-lucas-classic-hits': 'Oldies & Live', 'dj-lucas-slow': 'Love & Romance' };   // the DWs rows have no genre of their own

/** Month 1-12 in Denver, so every listener sees the same pool list. */
export function denverMonth(now: number): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', month: 'numeric' }).format(new Date(now)));
}

function chunkItems(archiveId: string, subtitle: string, poolId: string, channelId: string, rows: { part: number; file: string; src: string; secs: number; est: number }[]): SchedItem[] {
  const items: SchedItem[] = [];
  for (let k = 0; k < rows.length; k += DJ_LUCAS_CHUNK) {
    const tracks: SchedTrack[] = rows.slice(k, k + DJ_LUCAS_CHUNK).map((r) => ({ programId: `${archiveId}::${r.part}`, archiveId, partNo: r.part, bank: 'music', poolId,
      channelId, guideId: 'audio-podcasts', title: displayTitle(r.file), subtitle, src: r.src, durationSeconds: r.est ? undefined : r.secs }));
    items.push({ id: `${archiveId}#${k / DJ_LUCAS_CHUNK}`, tracks });
  }
  return items;
}

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** DJ Lucas songs as genre items: `genre` is the VA genre label, so groupByGenre files them next to every other album.
 *  `seasonal` items (Halloween) are only returned in October and must stay out of "All music". */
export function djLucasGenreItems(m: Manifest, now: number = Date.now(), skip: Readonly<Record<string, readonly string[]>> = {}): { genre: string; item: SchedItem; seasonal: boolean }[] {
  const gone = (id: string, file: string): boolean => Boolean(skip[id]?.includes(file));
  const month = denverMonth(now);
  const seasonal = new Map(m.pools.filter((d) => d.seasonalMonth).map((d) => [d.id, d.seasonalMonth as number]));
  const out: { genre: string; item: SchedItem; seasonal: boolean }[] = [];
  const push = (genre: string, plId: string | null, items: SchedItem[]): void => {
    const sm = plId ? seasonal.get(plId) : undefined;
    if (sm && sm !== month) return;
    for (const item of items) if (item.tracks.length) out.push({ genre, item, seasonal: Boolean(sm) });
  };
  for (const a of m.albums) {
    if (!a.pl) continue;                       // DWs Collection: played through its virtual albums
    const genre = a.g || 'Pop & Hits'; const poolId = `music-genre-${slug(genre)}`; const ch = `music-pool-${slug(genre)}`;
    const rows = a.tr.map((t, idx) => ({ t, part: idx + 1 })).filter(({ t }) => !t[4]?.includes('x') && !gone(a.i, t[0]))
      .map(({ t, part }) => ({ part, file: t[0], src: `/download/${encodeURIComponent(a.i)}/${segs(t[0])}`, secs: t[2], est: t[3] }));
    push(genre, a.pl, chunkItems(a.i, a.t, poolId, ch, rows));
  }
  for (const v of m.virtual) {
    const genre = GENRE_BY_POOL[v.pl] ?? 'Pop & Hits'; const poolId = `music-genre-${slug(genre)}`; const ch = `music-pool-${slug(genre)}`;
    const rows = v.tr.filter((t) => !t[5]?.includes('x') && !gone(t[0], t[1])).map((t) => ({ part: t[6], src: `/download/${encodeURIComponent(t[0])}/${segs(t[1])}`, file: t[1], secs: t[3], est: t[4], item: t[0] }));
    const bySrc = new Map<string, typeof rows>(); for (const r of rows) bySrc.set(r.item, [...(bySrc.get(r.item) ?? []), r]);   // programId must name the real Archive item
    for (const [item, rs] of bySrc) push(genre, v.pl, chunkItems(item, v.t, poolId, ch, rs).map((it) => ({ ...it, id: `${v.id}|${it.id}` })));
  }
  return out;
}

export async function loadDjLucasGenreItems(now: number = Date.now()): Promise<{ genre: string; item: SchedItem; seasonal: boolean }[]> {
  const [mod, dd] = await Promise.all([import('../data/djLucasAlbumsManifest.json'), import('../data/musicDedupe.json')]);
  return djLucasGenreItems(mod.default as unknown as Manifest, now, (dd.default as unknown as { skip: Record<string, string[]> }).skip);
}
