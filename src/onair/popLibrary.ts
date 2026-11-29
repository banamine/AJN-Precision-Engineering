// AJN On Air Phase 3b: the app library's "Pop & Hits" music as planner tracks. Pure functions.
// The Library Music deck already has a "Pop & Hits" pool (musicGenrePools.ts). This turns its tracks into the same MusicTrack
// shape the 24-hour planner uses, tagged source 'library-pop', so they are mixed in with the Billboard songs by the picker
// (see DEFAULT_SOURCE_WEIGHTS in musicPicker.ts). Only tracks with a REAL length are used: the planner packs breaks to exact
// lengths, so a track whose length is only an estimate stays out (it still plays in the Library Music deck).
import type { MusicTrack } from './musicLibrary';
import { POP_SOURCE } from './musicPicker';

/** Genre id used for these tracks (added to musicGenres.json; separate from the Billboard 'pop-indie' so the two do not block each other's genre-run rule). */
export const POP_GENRE = 'pop-hits';
export const POP_GENRE_LABEL = 'Pop & Hits';
const MAX_TRACKS_PER_ITEM = 300;

/** The part of the deck's pool tracks (SchedTrack) this needs. */
export interface PoolTrack { src: string; title: string; subtitle?: string; programId?: string; durationSeconds?: number }
export interface PoolItem { id: string; tracks: readonly PoolTrack[] }
export interface PoolLike { items: readonly PoolItem[] }

export interface PopLibraryResult { tracks: MusicTrack[]; skippedNoLength: number; skippedDuplicate: number }

/** "Artist - Title" when the name has that shape, otherwise the album stands in as the artist (so one album is not played back to back). */
export function splitArtistTitle(title: string, album: string | undefined): { artist: string; title: string } {
  const i = title.indexOf(' - ');
  if (i > 0 && i < title.length - 3) return { artist: title.slice(0, i).trim(), title: title.slice(i + 3).trim() };
  return { artist: (album ?? '').trim() || 'Unknown', title: title.trim() };
}

export function musicTracksFromPool(pool: PoolLike): PopLibraryResult {
  const tracks: MusicTrack[] = [];
  const seen = new Set<string>();
  let skippedNoLength = 0;
  let skippedDuplicate = 0;
  for (const item of pool.items) {
    item.tracks.forEach((t, n) => {
      if (!(typeof t.durationSeconds === 'number' && t.durationSeconds > 0)) { skippedNoLength++; return; }
      const id = `pop::${t.programId ?? `${item.id}::${n + 1}`}`;
      if (seen.has(id)) { skippedDuplicate++; return; }
      seen.add(id);
      const at = splitArtistTitle(t.title, t.subtitle);
      tracks.push({
        id, file: t.src, artist: at.artist, title: at.title, genre: POP_GENRE, explicit: null, sizeBytes: null,
        durationSec: Math.round(t.durationSeconds), durationSource: 'verified', loudnessLufs: null, source: POP_SOURCE,
      });
    });
  }
  return { tracks, skippedNoLength, skippedDuplicate };
}

// ---- Stand-alone version for the dry-run tool and tests: build the same pool straight from the albums manifest. ----
// (The real deck builds this pool in musicGenrePools.ts; Phase 5 should use that pool, which also holds the Archive Music
// channel items. This version covers the manifest albums only.)
export interface ManifestAlbum { i: string; t: string; g?: string; tr: [string, number, number, number][] }
const segs = (p: string): string => p.split('/').map(encodeURIComponent).join('/');
const baseName = (f: string): string => f.split('/').pop()!.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/^\d+\s*[.\-)]\s*/, '').trim() || f;

export function popPoolFromManifest(albums: readonly ManifestAlbum[], skip?: Readonly<Record<string, readonly string[]>>): PoolLike {
  const items: PoolItem[] = [];
  for (const a of albums) {
    if (!a?.i || !Array.isArray(a.tr) || (a.g || POP_GENRE_LABEL) !== POP_GENRE_LABEL) continue;
    const skipSet = skip?.[a.i]?.length ? new Set(skip[a.i]) : null;
    const tracks: PoolTrack[] = [];
    a.tr.slice(0, MAX_TRACKS_PER_ITEM).forEach(([file, , seconds, est], idx) => {
      if (skipSet?.has(file)) return;
      tracks.push({ src: `/download/${encodeURIComponent(a.i)}/${segs(file)}`, title: baseName(file), subtitle: a.t, programId: `${a.i}::${idx + 1}`, durationSeconds: est ? undefined : seconds });
    });
    if (tracks.length) items.push({ id: a.i, tracks });
  }
  return { items };
}
