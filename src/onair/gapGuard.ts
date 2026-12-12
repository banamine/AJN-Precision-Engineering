// Never-silent guard for On Air music blocks (pure rules, no audio here).
// A music block that is supposed to be audible must not stay silent. This turns "how long has the on-air deck been dead" into the next step:
// kick play(), then fill the rest of the block with other Library songs, then the visible Live 109 backup. It also says when a block that ENDED early
// (a concert whose real audio ran out before its planned length) should be filled instead of handed to a next show that is not loaded yet.
export const GAP_KICK_MS = 3000;
export const GAP_FILL_MS = 8000;
export const GAP_FILL_FAILOVER_MS = 2000; // the engine itself muted the deck (FAILOVER): there is no reason to wait
export const GAP_BACKUP_MS = 20000;
export const EARLY_END_FILL_MS = 60000;   // a block that ends with more than this left is filled, not cut short
export const FILL_MIN_LEFT_SEC = 20;      // with less than this left the normal exit is closer than any filler

export interface GapState { since: number | null; stage: 0 | 1 | 2 | 3 }
export interface GapInput { expected: boolean; dead: boolean; failover: boolean; nowMs: number }
export type GapVerdict = 'ok' | 'kick' | 'fill' | 'backup';

export const newGapState = (): GapState => ({ since: null, stage: 0 });

export function gapStep(s: GapState, i: GapInput): GapVerdict {
  if (!i.expected || !i.dead) { s.since = null; s.stage = 0; return 'ok'; }
  if (s.since === null) s.since = i.nowMs;
  const dead = i.nowMs - s.since;
  if (dead >= GAP_BACKUP_MS && s.stage < 3) { s.stage = 3; return 'backup'; }
  if (dead >= (i.failover ? GAP_FILL_FAILOVER_MS : GAP_FILL_MS) && s.stage < 2) { s.stage = 2; return 'fill'; }
  if (dead >= GAP_KICK_MS && s.stage < 1 && !i.failover) { s.stage = 1; return 'kick'; }
  return 'ok';
}

/** True when a block's audio ended so far before its exit that the next show cannot be on air yet. */
export function endedTooEarly(msToExit: number | null): boolean {
  return msToExit !== null && Number.isFinite(msToExit) && msToExit > EARLY_END_FILL_MS;
}
