/* "Set Level" meter model for On Air. Pure: turns a real commanded gain (0–1, what the engine is applying to a deck) into
 * the listener's 0–25 dial reading and a 10-segment bar (each segment = one 2.5 dial step). Nothing here measures or invents
 * loudness: if the engine has no value for a deck, the meter reports 'idle' and shows no bar. */
import { DIAL_MAX, DIAL_STEP, dialFromGain } from '../utils/volumeScale';

export const LEVEL_SEGMENTS = DIAL_MAX / DIAL_STEP; // 10

export type LevelMeterState = 'idle' | 'set' | 'rising';
export interface LevelReading {
  state: LevelMeterState;
  dial: number | null;      // 0–25, one decimal; null when idle
  segments: number;         // 0–10 lit segments
  label: string;            // honest text for screen readers / caption
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** gain: the gain the engine is applying now (null/undefined/NaN = unknown). target: gain it is rising toward (rise-and-stay). */
export function readLevel(gain: number | null | undefined, target?: number | null): LevelReading {
  if (gain === null || gain === undefined || !Number.isFinite(gain)) return { state: 'idle', dial: null, segments: 0, label: 'No level yet' };
  const dial = Math.round(dialFromGain(clamp01(gain)) * 10) / 10;
  const segments = Math.min(LEVEL_SEGMENTS, Math.round(dial / DIAL_STEP));
  const rising = target !== null && target !== undefined && Number.isFinite(target) && dialFromGain(clamp01(target)) - dial >= 0.5;
  return rising
    ? { state: 'rising', dial, segments, label: `Level ${dial} of ${DIAL_MAX}, rising to ${Math.round(dialFromGain(clamp01(target as number)) * 10) / 10}` }
    : { state: 'set', dial, segments, label: `Level ${dial} of ${DIAL_MAX}` };
}

/** Per-segment lit flags for rendering. */
export const segmentFlags = (r: LevelReading): boolean[] => Array.from({ length: LEVEL_SEGMENTS }, (_, i) => i < r.segments);
