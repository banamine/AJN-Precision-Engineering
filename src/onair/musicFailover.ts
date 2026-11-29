// AJN On Air Phase 3b: run-time backup for music. Pure state machine: it never touches audio or the network.
// The player reports what happened; this says what to do next. Rules:
//  - one song that will not load: skip to the next planned song (nothing else changes);
//  - two in a row (FAILURES_TO_TRIP): the archive music is treated as down. The rest of this break plays Live 109, and so do
//    the following breaks, until RETRY_AFTER_SEC has passed; then the next break tries a song again as a probe;
//  - a Live 109 station that fails is skipped for STATION_COOLDOWN_SEC and the other station is tried;
//  - nothing left to play: 'no-audio'. That is an explicit error state for the page to show, never a made-up success.
// Backup is always visible: status() gives the text for a badge, so a viewer is never told Library music is playing when it is not.
export const FAILURES_TO_TRIP = 2;
export const RETRY_AFTER_SEC = 5 * 60;
export const STATION_COOLDOWN_SEC = 2 * 60;
/** Never ask for a backup stretch shorter than this, however little of the break is left. */
export const MIN_BACKUP_SEC = 30;

export type FailoverAction =
  | { action: 'skip-track'; reason: string }
  | { action: 'use-backup'; station: string; forSec: number; reason: string }
  | { action: 'no-audio'; reason: string };

export type BreakSource =
  | { source: 'archive'; probe: boolean }
  | { source: 'backup'; station: string }
  | { source: 'none'; reason: string };

export interface FailoverStatus {
  state: 'archive-ok' | 'backup-live' | 'probing-archive' | 'no-audio';
  consecutiveFailures: number;
  backupStation: string | null;
  retryInSec: number | null;
  /** Plain text for a badge. Never claims Library music is playing while the backup is. */
  message: string;
}

export class MusicFailover {
  private fails = 0;
  private trippedAtMs: number | null = null;
  private stationIdx = 0;
  private readonly stationDeadUntil = new Map<string, number>();
  constructor(private readonly stations: readonly string[]) {}

  private aliveStation(nowMs: number): string | null {
    for (let k = 0; k < this.stations.length; k++) {
      const s = this.stations[(this.stationIdx + k) % this.stations.length];
      if ((this.stationDeadUntil.get(s) ?? 0) <= nowMs) { this.stationIdx = (this.stationIdx + k) % this.stations.length; return s; }
    }
    return null;
  }

  /** A song could not be loaded. remainingBreakSec = planned time left in the current break. */
  trackFailed(nowMs: number, remainingBreakSec: number): FailoverAction {
    this.fails++;
    if (this.fails < FAILURES_TO_TRIP) return { action: 'skip-track', reason: `song did not load (${this.fails} of ${FAILURES_TO_TRIP})` };
    this.trippedAtMs = nowMs;
    const station = this.aliveStation(nowMs);
    if (!station) return { action: 'no-audio', reason: 'archive music is not loading and no Live 109 station is available' };
    return { action: 'use-backup', station, forSec: Math.max(MIN_BACKUP_SEC, Math.round(remainingBreakSec)), reason: 'archive music is not loading' };
  }

  /** A song actually started playing: the archive is fine again. */
  trackStarted(): void { this.fails = 0; this.trippedAtMs = null; }

  /** A Live 109 station failed. Returns the next thing to do. */
  stationFailed(station: string, nowMs: number, remainingBreakSec: number): FailoverAction {
    this.stationDeadUntil.set(station, nowMs + STATION_COOLDOWN_SEC * 1000);
    const next = this.aliveStation(nowMs);
    if (!next) return { action: 'no-audio', reason: 'archive music and every Live 109 station failed' };
    return { action: 'use-backup', station: next, forSec: Math.max(MIN_BACKUP_SEC, Math.round(remainingBreakSec)), reason: `${station} did not load` };
  }

  /** Where should a break that starts now get its music? */
  breakStarts(nowMs: number): BreakSource {
    if (this.trippedAtMs === null) return { source: 'archive', probe: false };
    if (nowMs - this.trippedAtMs >= RETRY_AFTER_SEC * 1000) return { source: 'archive', probe: true };
    const station = this.aliveStation(nowMs);
    return station ? { source: 'backup', station } : { source: 'none', reason: 'archive music is not loading and no Live 109 station is available' };
  }

  status(nowMs: number): FailoverStatus {
    if (this.trippedAtMs === null) return { state: 'archive-ok', consecutiveFailures: this.fails, backupStation: null, retryInSec: null, message: this.fails ? 'Library music: a song did not load, skipped' : 'Library music' };
    const left = Math.max(0, Math.ceil((RETRY_AFTER_SEC * 1000 - (nowMs - this.trippedAtMs)) / 1000));
    if (left === 0) return { state: 'probing-archive', consecutiveFailures: this.fails, backupStation: null, retryInSec: 0, message: 'Library music is down: trying it again' };
    const station = this.aliveStation(nowMs);
    if (!station) return { state: 'no-audio', consecutiveFailures: this.fails, backupStation: null, retryInSec: left, message: 'No music: Library music and Live 109 are both not loading' };
    return { state: 'backup-live', consecutiveFailures: this.fails, backupStation: station, retryInSec: left, message: `Library music is not loading: playing ${station} as backup (retry in ${Math.ceil(left / 60)} min)` };
  }
}
