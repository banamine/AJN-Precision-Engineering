/* The On Air song list (src/data/onAirSongs.json, Archive item capture-25-april-2026-03-06-58-pm-00000) also plays on the normal audio side:
 * every song is filed into an existing genre pool ("Pop & Hits", "Country & Folk", ...) and "All music"; songs that fit no genre go to "More Music".
 * Same shape and rules as djLucasGenreItems: chunked items, track keys `<archiveId>::<position>`, REAL durations only (these are verified). */
import type { SchedItem, SchedTrack } from './roundRobinSchedule.ts';
import type { ExtraGenreItem } from './musicGenrePools.ts';

export const ONAIR_SONG_CHUNK = 12;
export interface OnAirSongRow { id: string; file: string; artist: string; title: string; genre: string; durationSec?: number | null }

const ARTIST_GENRE: Record<string, string> = {
  'AC_DC': 'Rock & Metal', "Guns N' Roses": 'Rock & Metal', 'Evanescence': 'Rock & Metal', 'Arctic Monkeys': 'Rock & Metal', 'LMBSA': 'Rock & Metal',
  'The Alan Parsons Project': 'Rock & Metal', 'Calvin Harris': 'House & Dance', 'Coldplay': 'Pop & Hits', 'Teddy Swims': 'Pop & Hits', 'CoComelon': 'More Music',
};
const BY_LIST_GENRE: Record<string, string> = {
  pop: 'Pop & Hits', kpop: 'Pop & Hits', country: 'Country & Folk', classic: 'Oldies & Live', 'classic-favs': 'Pop & Hits', latin: 'Latin & Reggae',
  'hiphop-rnb': 'More Music', originals: 'More Music',
};
/** The normal-side genre for one song (artist rule first, then the On Air list genre, else More Music). */
export const normalGenreFor = (s: Pick<OnAirSongRow, 'artist' | 'genre'>): string => ARTIST_GENRE[s.artist] ?? BY_LIST_GENRE[s.genre] ?? 'More Music';

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const archiveIdOf = (file: string): string => decodeURIComponent(file.split('/')[2] ?? 'onair-songs');

export function onAirSongGenreItems(songs: readonly OnAirSongRow[]): ExtraGenreItem[] {
  const byGenre = new Map<string, { s: OnAirSongRow; part: number }[]>();
  songs.forEach((s, i) => {
    if (!s.file || !s.durationSec || s.durationSec < 30) return;
    const g = normalGenreFor(s); const l = byGenre.get(g) ?? []; l.push({ s, part: i + 1 }); byGenre.set(g, l);
  });
  const out: ExtraGenreItem[] = [];
  for (const [genre, rows] of byGenre) {
    const poolId = `music-genre-${slug(genre)}`; const channelId = `music-pool-${slug(genre)}`;
    for (let k = 0; k < rows.length; k += ONAIR_SONG_CHUNK) {
      const chunk = rows.slice(k, k + ONAIR_SONG_CHUNK);
      const tracks: SchedTrack[] = chunk.map(({ s, part }) => { const archiveId = archiveIdOf(s.file); return { programId: `${archiveId}::${part}`, archiveId, partNo: part, bank: 'music', poolId,
        channelId, guideId: 'audio-podcasts', title: `${s.artist} - ${s.title}`, subtitle: 'AJN On Air songs', src: s.file, durationSeconds: s.durationSec ?? undefined }; });
      const item: SchedItem = { id: `onair-songs|${slug(genre)}#${k / ONAIR_SONG_CHUNK}`, tracks };
      out.push({ genre, item });
    }
  }
  return out;
}
