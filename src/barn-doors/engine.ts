/* Barn-door transition: pure timing rules (kept free of React/YouTube so they can be unit-tested).
 * Proven in the standalone two-player test (2026-12-01): next clip starts muted behind the closed doors,
 * the doors only open after YouTube reports it PLAYING and it has advanced. No fake success: a stalled or
 * failed next clip keeps the doors shut and shows an error. */
export const CLOSE_MS = 1800;          // door travel, matches the recorded door sound
export const OPEN_MS = 1800;
export const LEAD_SEC = 4.5;           // start closing this long before the clip ends (doors are shut ~2.7 s before the end)
export const MIN_CLOSED_SEC = 2.5;     // minimum time fully closed, counted from the doors reaching the middle
export const CONFIRM_SEC = 0.5;        // next clip must have played this long before the doors may open
export const LOAD_TIMEOUT_MS = 20000;  // next clip not playing by then -> error, doors stay shut
export const YT_PLAYING_STATE = 1;

export interface CloseInput { duration: number; time: number; maxPlaySec: number }
/** True when the front clip should hand over now: near its end, or past the chosen maximum play time. */
export function shouldClose({ duration, time, maxPlaySec }: CloseInput): boolean {
  if (!(duration > 0) || !(time >= 0)) return false;
  if (duration - time <= LEAD_SEC) return true;
  return maxPlaySec > 0 && time >= maxPlaySec;
}

export interface OpenInput { closedForSec: number; nextState: number; nextTime: number }
/** True when the doors may open: closed long enough AND the next clip is truly playing. */
export function canOpen({ closedForSec, nextState, nextTime }: OpenInput): boolean {
  return nextState === YT_PLAYING_STATE && nextTime >= CONFIRM_SEC && closedForSec >= MIN_CLOSED_SEC;
}

export interface QueueItem { videoId: string; title: string; channel: string }
export const nextIndex = (i: number, n: number, step = 1): number => (n > 0 ? (((i + step) % n) + n) % n : 0);

/** Pull an 11-character YouTube id out of a pasted link or bare id; null when there is none. */
export function parseVideoId(value: string): string | null {
  const v = value.trim();
  const m = v.match(/(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([\w-]{11})(?![\w-])/);
  if (m) return m[1];
  return /^[\w-]{11}$/.test(v) ? v : null;
}
