// AJN On Air Phase 1: music library types, validation and summary.
// Pure functions, no side effects, no UI. Durations are provisional until
// the indexer replaces durationSource "estimated-from-size" with "verified".
import library from '../data/musicLibrary.json';
import genres from '../data/musicGenres.json';

export type DurationSource = 'verified' | 'estimated-from-size' | 'unknown';

export interface MusicTrack {
  id: string;
  file: string;
  artist: string;
  title: string;
  genre: string;
  /** null = not yet flagged; treated as clean until set. */
  explicit: boolean | null;
  sizeBytes: number | null;
  durationSec: number | null;
  durationSource: DurationSource;
  /** Integrated loudness measured offline; null until measured. */
  loudnessLufs: number | null;
  source: string;
  /** Phase 5: relative chance of being drawn (default 1). Favourites > 1. */
  weight?: number;
}

export const DURATION_MIN_SEC = 60;
export const DURATION_MAX_SEC = 900;

export type TrackScope = 'any' | 'overnight-only' | 'rejected';

export interface TrackCheck {
  scope: TrackScope;
  provisional: boolean;
  reasons: string[];
}

export function checkTrack(t: MusicTrack, knownGenres: ReadonlySet<string>): TrackCheck {
  const reasons: string[] = [];
  const d = t.durationSec;
  if (d === null || !Number.isFinite(d)) {
    return { scope: 'overnight-only', provisional: true, reasons: ['no duration: quarantined to overnight only'] };
  }
  if (d < DURATION_MIN_SEC || d > DURATION_MAX_SEC) {
    return { scope: 'rejected', provisional: false, reasons: [`duration ${d}s outside ${DURATION_MIN_SEC}-${DURATION_MAX_SEC}s`] };
  }
  if (!knownGenres.has(t.genre)) reasons.push(`unknown genre "${t.genre}"`);
  if (t.durationSource === 'unknown') {
    return { scope: 'overnight-only', provisional: true, reasons: [...reasons, 'duration source unknown: overnight only'] };
  }
  return { scope: 'any', provisional: t.durationSource !== 'verified', reasons };
}

export interface MusicLibrarySummary {
  total: number;
  verified: number;
  provisional: number;
  overnightOnly: number;
  rejected: number;
  minSec: number | null;
  maxSec: number | null;
  totalSec: number;
  byGenre: Record<string, number>;
  withLoudness: number;
  explicitTrue: number;
  explicitUnset: number;
}

export function summarizeMusicLibrary(
  tracks: readonly MusicTrack[],
  genreIds: readonly string[],
): MusicLibrarySummary {
  const known = new Set(genreIds);
  const s: MusicLibrarySummary = {
    total: tracks.length, verified: 0, provisional: 0, overnightOnly: 0, rejected: 0,
    minSec: null, maxSec: null, totalSec: 0, byGenre: {}, withLoudness: 0, explicitTrue: 0, explicitUnset: 0,
  };
  for (const t of tracks) {
    const c = checkTrack(t, known);
    if (c.scope === 'rejected') { s.rejected++; continue; }
    if (c.scope === 'overnight-only') s.overnightOnly++;
    else if (c.provisional) s.provisional++;
    else s.verified++;
    const d = t.durationSec;
    if (d !== null) {
      s.totalSec += d;
      s.minSec = s.minSec === null ? d : Math.min(s.minSec, d);
      s.maxSec = s.maxSec === null ? d : Math.max(s.maxSec, d);
    }
    s.byGenre[t.genre] = (s.byGenre[t.genre] ?? 0) + 1;
    if (t.loudnessLufs !== null) s.withLoudness++;
    if (t.explicit === true) s.explicitTrue++;
    if (t.explicit === null) s.explicitUnset++;
  }
  return s;
}

export const musicTracks = library as MusicTrack[];
export const musicGenreIds: string[] = (genres as { id: string }[]).map((g) => g.id);
export const musicLibrarySummary: MusicLibrarySummary = summarizeMusicLibrary(musicTracks, musicGenreIds);
