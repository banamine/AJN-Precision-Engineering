// Dead-air detector for podcasts on On Air. Pure logic, no browser calls, so it can be tested.
// A podcast file often ends with seconds (sometimes minutes) of near-silence. On a wall-clock channel that is dead air.
// We end the episode early ONLY when all of these are true:
//   1. the audio tap is live (the meter can really read this deck: not a blocked/unreadable source that reads as zeros),
//   2. this episode has already been heard at a normal level (so "silent" can never just mean "the tap reads nothing"),
//   3. we are in the tail of the file (last DEAD_AIR_TAIL_SEC), so a long pause mid-show is never cut,
//   4. the level stayed below DEAD_AIR_DB for DEAD_AIR_HOLD_MS without a break.
export const DEAD_AIR_DB = -52;          // dBFS RMS, read before the element volume, so the volume knob does not matter
export const DEAD_AIR_HEARD_DB = -40;    // the episode must have been this loud at least once
export const DEAD_AIR_HOLD_MS = 3000;    // sustained quiet needed before skipping
export const DEAD_AIR_TAIL_SEC = 180;    // only the last 3 minutes of the file
export const DEAD_AIR_FORCE_MS = 10000;  // if the next deck is still not ready after this long, skip anyway

export interface DeadAirState { key: string; heard: boolean; quietSinceMs: number | null }
export interface DeadAirSample { levelDb: number; nowMs: number; remainingSec: number | null; standbyReady: boolean; tapLive: boolean }
export type DeadAirVerdict = 'ok' | 'skip';

export function newDeadAirState(key: string): DeadAirState { return { key, heard: false, quietSinceMs: null }; }

export function deadAirStep(s: DeadAirState, i: DeadAirSample): DeadAirVerdict {
  if (!i.tapLive) { s.quietSinceMs = null; return 'ok'; }
  if (i.levelDb >= DEAD_AIR_HEARD_DB) s.heard = true;
  if (i.levelDb > DEAD_AIR_DB) { s.quietSinceMs = null; return 'ok'; }
  if (s.quietSinceMs === null) s.quietSinceMs = i.nowMs;
  const armed = s.heard && i.remainingSec !== null && Number.isFinite(i.remainingSec) && i.remainingSec <= DEAD_AIR_TAIL_SEC;
  if (!armed) return 'ok';
  const quietMs = i.nowMs - s.quietSinceMs;
  if (quietMs >= DEAD_AIR_HOLD_MS && (i.standbyReady || quietMs >= DEAD_AIR_FORCE_MS)) return 'skip';
  return 'ok';
}
