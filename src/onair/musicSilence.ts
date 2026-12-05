// Library music silence watchdog (pure rules, no audio here). A planned Library song must be advancing while its block plays.
// The old watchdog only saw the browser's "waiting" event, so a song whose element sat paused (play() refused) or never started loading
// stayed silent until the block ended. This says what to do: nudge play() once, then report the song as failed so the existing
// failover skips it (and trips to the Live 109 backup after two in a row).
export const MUSIC_KICK_AFTER_MS = 4000;
export const MUSIC_FAIL_AFTER_MS = 12000;

export interface SilenceInput {
  /** Is this a planned Library song that should be audible right now (block PLAYING, the Start click done, tab visible)? */
  expected: boolean;
  currentTime: number;
  lastTime: number;
  /** When currentTime last moved, or when this song was pointed at the element. */
  lastAdvanceMs: number;
  nowMs: number;
  kicked: boolean; failAfterMs?: number }
export type SilenceVerdict = 'ok' | 'kick' | 'fail';

export function musicSilenceVerdict(i: SilenceInput): SilenceVerdict {
  if (!i.expected) return 'ok';
  if (Math.abs(i.currentTime - i.lastTime) > 0.05) return 'ok'; // a seek counts as movement too
  const quietMs = i.nowMs - i.lastAdvanceMs;
  if (quietMs >= (i.failAfterMs ?? MUSIC_FAIL_AFTER_MS)) return 'fail';
  if (quietMs >= MUSIC_KICK_AFTER_MS && !i.kicked) return 'kick';
  return 'ok';
}
