/* WALL TEMPLATE. The one place that says how a "wall" page (Hearings, Classic TV, and the Music Wall when it is switched over)
 * behaves. A wall page = ONE visible YouTube video that swaps behind barn doors. Every wall page uses these same rules, so they
 * all move the same way. Change a number here and every wall changes.
 *
 * Sequence (user decision 2026-12-05):
 *   - before Start the doors are SHUT (brass plate names the first clip)
 *   - Start: the first clip starts behind the shut doors (sound on), plays the same 4 s, then the doors open onto it
 *   - later clips: doors close, stay shut 0.5 s, the next clip starts behind them with its sound on, plays 4 s (YouTube's start-up text fades out), then the doors open
 *   - a clip that will not play is skipped, logged with the reason, and counted; 5 failures in a row stop with an error. */
import { useCallback, useState } from 'react';
import { useDoorStage, type DoorStageOptions, type DoorTarget } from './useDoorStage';

/** pause with the doors shut, after they close and before the next clip starts */
export const WALL_START_DELAY_MS = 500;
/** Every clip (the first one too): playing this long behind the shut doors (sound on) before the doors start to open.
 *  YouTube shows its own title bar, pause icon and control strip for about the first 3.5 s of playback and hides them after; measured
 *  from a screen recording 2026-12-05 (doors opened at 1.5 s showed all of it). 4.0 s lets that fade out behind the doors.
 *  To test another value without a new build, add ?openAfter=3 (seconds, 0.5 to 8) to the page address. */
export const WALL_OPEN_AFTER_SEC = 4.0;
export function wallOpenAfterSec(search = typeof window !== 'undefined' ? window.location.search : ''): number {
  const v = Number(new URLSearchParams(search).get('openAfter'));
  return Number.isFinite(v) && v >= 0.5 && v <= 8 ? v : WALL_OPEN_AFTER_SEC;
}
export const WALL_MAX_FAILS_IN_A_ROW = 5;
export const WALL_READY_TIMEOUT_MS = 12000;

/** useDoorStage with the wall timing filled in. Pages pass only what is theirs (sound + callbacks). */
export function useWallDoors(opts: Omit<DoorStageOptions, 'startDelayMs' | 'openAfterSec' | 'openFirstAfterSec' | 'audioBehindDoors'>, enabled = true) {
  return useDoorStage({ startDelayMs: WALL_START_DELAY_MS, openAfterSec: wallOpenAfterSec(), openFirstAfterSec: wallOpenAfterSec(), audioBehindDoors: true, ...opts }, enabled);
}

/** first clip (doors still in their start-screen state) starts behind the shut doors; every later clip goes through the doors */
export function startWallClip(doors: Pick<ReturnType<typeof useDoorStage>, 'phase' | 'startBehind' | 'go'>, target: DoorTarget): void {
  if (doors.phase === 'IDLE') doors.startBehind(target); else doors.go(target);
}

/** door sound on/off, remembered in this browser (same key the Music Wall already uses) */
export function useDoorSoundPref(): [boolean, () => void] {
  const [soundOn, setSoundOn] = useState(() => { try { return localStorage.getItem('ajn.barnDoors.sound') !== '0'; } catch { return true; } });
  const toggle = useCallback(() => setSoundOn((v) => { const n = !v; try { localStorage.setItem('ajn.barnDoors.sound', n ? '1' : '0'); } catch { /* storage blocked */ } return n; }), []);
  return [soundOn, toggle];
}


/** The address every wall page puts on its two YouTube iframes. One place, so the pages cannot drift.
 *  fs=0 hides YouTube's own full-screen button (and its f key): full screen is our own button on the stage wrapper, so the barn doors stay in view.
 *  `kiosk` (?kiosk=1) also hides the player controls and keyboard. Returns '' until there is a first video id. */
export function wallFrameSrc(vid: string | null | undefined, kiosk: boolean, origin: string): string {
  if (!vid) return '';
  return `https://www.youtube-nocookie.com/embed/${vid}?enablejsapi=1&playsinline=1&rel=0&fs=0${kiosk ? '&controls=0&disablekb=1&iv_load_policy=3' : ''}&origin=${encodeURIComponent(origin)}`;
}
