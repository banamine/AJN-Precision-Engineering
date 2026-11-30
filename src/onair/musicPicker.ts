// AJN On Air Phase 2: pick the songs for one music break.
// Pure TypeScript. No audio, no network, no DOM. Time is passed in; randomness is injected (seeded in tests).
// Rules (baseline spec): 3-hour cooldown per song, no artist twice within 8 consecutive songs, no 3 songs of one genre
// in a row, explicit songs only 22:00-05:00 Denver, unverified/overnight-only songs only overnight, packed to a target
// break length so the last song ends naturally.
import { checkTrack, type MusicTrack } from './musicLibrary';

export type BreakTier = 'bumper' | 'mid' | 'chapter' | 'clock-mid' | 'clock-short';

export interface TierSpec { targetSec: number; loSec: number; hiSec: number; maxTracks: number; stationId: boolean }

export const STATION_ID_SEC = 10;
export const PAUL_HARVEY_FILLER_SEC = 240;
export const RELAX_WINDOW_SEC = 90;
export const COOLDOWN_MS = 3 * 3600_000;
export const ARTIST_WINDOW = 8;
export const MAX_SAME_GENRE_RUN = 2;
export const SCARCE_UNPLAYED = 5;

export const TIERS: Record<BreakTier, TierSpec> = {
  bumper: { targetSec: 210, loSec: 150, hiSec: 270, maxTracks: 1, stationId: false },
  mid: { targetSec: 420, loSec: 330, hiSec: 510, maxTracks: 2, stationId: false },
  chapter: { targetSec: 480, loSec: 420, hiSec: 570, maxTracks: 3, stationId: true },
  'clock-mid': { targetSec: 240, loSec: 200, hiSec: 300, maxTracks: 2, stationId: false },
  'clock-short': { targetSec: 120, loSec: 100, hiSec: 150, maxTracks: 1, stationId: true },
};

/** Source tag of the existing app library's "Pop & Hits" pool (see popLibrary.ts). */
export const POP_SOURCE = 'library-pop';
/** Chance that a break tries to draw only from each named source (the rest of the time it draws from the others). A try can fail
 *  (spacing rules, length window), so 0.5 comes out as roughly 35-40% of songs from Pop & Hits. Edit to change the mix. */
export const DEFAULT_SOURCE_WEIGHTS: Readonly<Record<string, number>> = { [POP_SOURCE]: 0.5 };
/** A source needs at least this many usable songs before it gets its own share of breaks. */
export const MIN_SOURCE_SONGS = 8;

export type Rng = () => number;
/** Small seeded generator (mulberry32) so a day's plan can be reproduced. */
export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const denverHourFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', hour: 'numeric', hourCycle: 'h23' });
export function denverHour(ms: number): number { return Number(denverHourFmt.format(new Date(ms))); }
/** 22:00-05:00 Denver. */
export const explicitAllowedAt = (ms: number): boolean => { const h = denverHour(ms); return h >= 22 || h < 5; };
/** 23:00-05:00 Denver (the Late Night daypart). */
export const overnightAt = (ms: number): boolean => { const h = denverHour(ms); return h >= 23 || h < 5; };

interface PlayRecord { id: string; artist: string; genre: string; endMs: number }

export class MusicHistory {
  plays: PlayRecord[] = [];
  record(t: MusicTrack, endMs: number): void { this.plays.push({ id: t.id, artist: t.artist, genre: t.genre, endMs }); }
  onCooldown(id: string, nowMs: number): boolean {
    for (let i = this.plays.length - 1; i >= 0; i--) {
      const p = this.plays[i];
      if (p.id === id) return nowMs - p.endMs < COOLDOWN_MS;
    }
    return false;
  }
  /** Last n played tracks, oldest first. */
  recent(n: number): PlayRecord[] { return this.plays.slice(-n); }
  /** Drop the oldest half of the history (FIFO) so songs can recycle. */
  dropOldestHalf(): void { this.plays = this.plays.slice(Math.floor(this.plays.length / 2)); }
}

export interface BreakPick {
  tier: BreakTier;
  targetSec: number;
  tracks: MusicTrack[];
  stationId: boolean;
  /** Songs plus the 10-second station ID when the tier has one. */
  totalSec: number;
  /** Which rules had to be relaxed to fill this break, in the order they were given up. Empty = all rules held. */
  relaxed: string[];
  /** Set when no song could be used at all: one Paul Harvey clip stands in. Never dead air, never silent. */
  fallback: 'paul-harvey' | null;
}

const dur = (t: MusicTrack): number => t.durationSec as number;

export class MusicPicker {
  readonly history = new MusicHistory();
  constructor(private readonly tracks: readonly MusicTrack[], private readonly knownGenres: ReadonlySet<string>, private readonly rng: Rng, private readonly sourceWeights?: Readonly<Record<string, number>>) {}

  /** Songs that may play at this moment, ignoring cooldown and spacing. */
  private usable(nowMs: number): MusicTrack[] {
    const overnight = overnightAt(nowMs);
    const explicitOk = explicitAllowedAt(nowMs);
    return this.tracks.filter((t) => {
      const c = checkTrack(t, this.knownGenres);
      if (c.scope === 'rejected') return false;
      if (!Number.isFinite(t.durationSec)) return false; // never plan a song whose length is unknown
      if (c.scope === 'overnight-only' && !overnight) return false;
      if (t.explicit === true && !explicitOk) return false;
      if ((t.weight ?? 1) <= 0) return false;
      return true;
    });
  }

  /**
   * Pick the songs for one break that starts at nowMs. Records them in the history with their real end times.
   * relax level 0 = all rules; 1 = give up the genre rule; 2 = also the artist rule; 3 = also the cooldown (least recently played first).
   */
  pick(tier: BreakTier, nowMs: number): BreakPick {
    const spec = TIERS[tier];
    const usable = this.usable(nowMs);
    const base = { tier, targetSec: spec.targetSec, stationId: spec.stationId };
    if (usable.length === 0) {
      return { ...base, tracks: [], totalSec: PAUL_HARVEY_FILLER_SEC + (spec.stationId ? STATION_ID_SEC : 0), relaxed: ['no-usable-songs'], fallback: 'paul-harvey' };
    }
    // Scarcity: fewer than 5 songs off cooldown -> forget the oldest half of the history.
    if (usable.filter((t) => !this.history.onCooldown(t.id, nowMs)).length < SCARCE_UNPLAYED) this.history.dropOldestHalf();

    const relaxedNames = ['genre-run', 'artist-window', 'cooldown'];
    const attempt = (pool: MusicTrack[], level: number, strict: boolean): BreakPick | null => {
      const found = this.search(pool, spec, nowMs, level);
      if (!found || (strict && (found.windowRelaxed || found.outsideRelaxed))) return null;
      const relaxed = relaxedNames.slice(0, level);
      if (found.windowRelaxed) relaxed.push('length-window');
      if (found.outsideRelaxed) relaxed.push('length-closest');
      const songSec = found.tracks.reduce((a, t) => a + dur(t), 0);
      let end = nowMs;
      for (const t of found.tracks) { end += dur(t) * 1000; this.history.record(t, end); }
      return { ...base, tracks: found.tracks, totalSec: songSec + (spec.stationId ? STATION_ID_SEC : 0), relaxed, fallback: null };
    };
    // Source mix: roll once for which source this whole break draws from; if that source cannot fill the break with every rule
    // and the length window intact, fall through to the normal search over all sources.
    const pref = this.preferredSource(usable);
    if (pref) {
      const r = attempt(usable.filter((t) => t.source === pref), 0, true);
      if (r) return r;
    }
    for (let level = 0; level <= 3; level++) {
      const r = attempt(usable, level, false);
      if (r) return r;
    }
    // Unreachable in practice (level 3 accepts any usable song), kept so there is never a silent gap.
    return { ...base, tracks: [], totalSec: PAUL_HARVEY_FILLER_SEC, relaxed: ['search-failed'], fallback: 'paul-harvey' };
  }

  /** Which source this break should draw from, or null for "any". Uses one rng roll, and none when only one source is in play. */
  private preferredSource(usable: MusicTrack[]): string | null {
    const w = this.sourceWeights;
    if (!w) return null;
    const counts = new Map<string, number>();
    for (const t of usable) counts.set(t.source, (counts.get(t.source) ?? 0) + 1);
    if (counts.size < 2) return null;
    const eligible = [...counts].filter(([, n]) => n >= MIN_SOURCE_SONGS).map(([k]) => k);
    if (eligible.length < 2) return null;
    const named = eligible.filter((k) => w[k] !== undefined);
    const rest = eligible.filter((k) => w[k] === undefined);
    const used = named.reduce((a, k) => a + w[k], 0);
    const restShare = rest.length ? Math.max(0, 1 - used) / rest.length : 0;
    const shares = [...named.map((k) => [k, w[k]] as const), ...rest.map((k) => [k, restShare] as const)];
    const total = shares.reduce((a, [, x]) => a + x, 0);
    if (!(total > 0)) return null;
    let roll = this.rng() * total;
    for (const [k, x] of shares) { roll -= x; if (roll < 0) return k; }
    return shares[shares.length - 1][0];
  }

  private search(usable: MusicTrack[], spec: TierSpec, nowMs: number, level: number) {
    const pool = level >= 3 ? usable : usable.filter((t) => !this.history.onCooldown(t.id, nowMs));
    if (pool.length === 0) return null;
    const recent = this.history.recent(ARTIST_WINDOW);
    const okNext = (seq: MusicTrack[], t: MusicTrack): boolean => {
      if (seq.includes(t)) return false;
      if (level < 2) {
        const artists = [...recent.map((p) => p.artist), ...seq.map((s) => s.artist)].slice(-ARTIST_WINDOW);
        if (artists.includes(t.artist)) return false;
      }
      if (level < 1) {
        const genres = [...recent.map((p) => p.genre), ...seq.map((s) => s.genre)];
        const tail = genres.slice(-MAX_SAME_GENRE_RUN);
        if (tail.length === MAX_SAME_GENRE_RUN && tail.every((g) => g === t.genre)) return false;
      }
      return true;
    };
    const combos: { tracks: MusicTrack[]; sum: number }[] = [];
    for (const a of pool) {
      if (!okNext([], a)) continue;
      combos.push({ tracks: [a], sum: dur(a) });
      if (spec.maxTracks >= 2) {
        for (const b of pool) {
          if (!okNext([a], b)) continue;
          combos.push({ tracks: [a, b], sum: dur(a) + dur(b) });
        }
      }
    }
    if (spec.maxTracks >= 3) {
      // Triples are expensive: only when pairs and singles do not already land close, and over a bounded random subset.
      const bestErr = combos.reduce((m, c) => Math.min(m, Math.abs(c.sum - spec.targetSec)), Infinity);
      if (bestErr > 20) {
        const subset = [...pool].sort(() => this.rng() - 0.5).slice(0, 40);
        for (const a of subset) {
          if (!okNext([], a)) continue;
          for (const b of subset) {
            if (!okNext([a], b)) continue;
            for (const c of subset) {
              if (!okNext([a, b], c)) continue;
              combos.push({ tracks: [a, b, c], sum: dur(a) + dur(b) + dur(c) });
            }
          }
        }
      }
    }
    if (combos.length === 0) return null;
    const err = (c: { sum: number }) => Math.abs(c.sum - spec.targetSec);
    const within = (lo: number, hi: number) => combos.filter((c) => c.sum >= lo && c.sum <= hi);
    let windowRelaxed = false;
    let outsideRelaxed = false;
    let cands = within(spec.loSec, spec.hiSec);
    if (cands.length === 0) { windowRelaxed = true; cands = within(spec.loSec - RELAX_WINDOW_SEC, spec.hiSec + RELAX_WINDOW_SEC); }
    if (cands.length === 0) { outsideRelaxed = true; cands = combos; }
    const best = cands.reduce((m, c) => Math.min(m, err(c)), Infinity);
    // Weighted random over every combination that fits the length window: a favourite song (weight 3) is three times as likely as a
    // normal one (weight 1), and a combination that lands further from the target length is less likely (halves about every 28 s).
    // With all weights at 1 this still prefers the near-best lengths, as before.
    const wOf = (c: { tracks: MusicTrack[] }): number => c.tracks.reduce((a, t) => a * (t.weight ?? 1), 1);
    const score = (c: { tracks: MusicTrack[]; sum: number }): number => wOf(c) * Math.exp(-(err(c) - best) / 40);
    let roll = this.rng() * cands.reduce((a, c) => a + score(c), 0);
    let chosen = cands[cands.length - 1];
    for (const c of cands) { roll -= score(c); if (roll < 0) { chosen = c; break; } }
    return { tracks: chosen.tracks, windowRelaxed, outsideRelaxed };
  }
}
