/* Song-to-song mixing inside a Library music block.
 * Pure rules only (no audio here): when to pre-load the next song on the spare element, when to start the blend, and the equal-power gains.
 * useOnAirPlayout.ts does the actual playing. The engine's own block exit (10 s fade to the next segment) is never touched:
 * no blend starts if the block is about to exit, and the engine is told the block is shorter by one blend per song change. */
import { equalPowerLevel } from './dayparts';

/** Length of the song-to-song blend. */
export const TRACK_MIX_MS = 5000;
/** The next song starts loading on the spare element this long before the current one ends. */
export const TRACK_PREP_MS = 25000;
/** No blend if the engine will start its own block exit within this much after the blend would finish. */
export const TRACK_MIX_EXIT_GUARD_MS = 3000;

/** Track lengths as the engine should see them: every song except the last is shortened by one blend, because the next song starts under its tail. */
export function mixedLengthsMs(durationsMs: number[]): number[] {
  return durationsMs.map((d, i) => (i < durationsMs.length - 1 && d > TRACK_MIX_MS * 2 ? d - TRACK_MIX_MS : d));
}

export interface MixInput { remainingMs: number; hasNext: boolean; msToBlockExit: number | null; mixing: boolean; prepared: boolean; spareReady: boolean }

/** 'prep' = start loading the next song on the spare; 'start' = begin the blend now; 'wait' = do nothing yet. */
export function trackMixDecision(i: MixInput): 'prep' | 'start' | 'wait' {
  if (i.mixing || !i.hasNext || !Number.isFinite(i.remainingMs) || i.remainingMs <= 0) return 'wait';
  if (i.msToBlockExit !== null && i.msToBlockExit < TRACK_MIX_MS + TRACK_MIX_EXIT_GUARD_MS) return 'wait';
  if (i.remainingMs <= TRACK_MIX_MS && i.prepared && i.spareReady) return 'start';
  if (!i.prepared && i.remainingMs <= TRACK_PREP_MS) return 'prep';
  return 'wait';
}

/** Gains for the two songs at `elapsedMs` into a blend (equal power: in^2 + out^2 = 1). */
export function trackMixGains(elapsedMs: number, durMs: number = TRACK_MIX_MS): { incoming: number; outgoing: number; done: boolean } {
  const f = durMs > 0 ? Math.max(0, Math.min(1, elapsedMs / durMs)) : 1;
  return { incoming: equalPowerLevel(f), outgoing: equalPowerLevel(1 - f), done: f >= 1 };
}
