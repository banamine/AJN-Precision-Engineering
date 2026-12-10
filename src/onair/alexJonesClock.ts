// AJN On Air: the Alex Jones affiliate clock (Alex Jones shows only). No music.
// :00-:29 talk | :29 one news clip | talk | :57:50 station ID | talk resumes in the next hour.
// Talk time only advances while talk plays, so the episode resumes where it stopped. The clock is tied to wall time, so a
// news clip that runs a little long shortens the next talk part, it never moves the next break.
import type { BreakSource, BreakTier, BuildOpts, EpisodeInfo, PlanSegment, PodcastPlan } from './breakPlanner';

const HOUR = 3600;
const CLOCK_MID_SEC = 29 * 60;
const CLOCK_SHORT_SEC = 57 * 60 + 50;

/** Next clock break strictly after second-of-hour s. Hour boundaries are the same in every whole-hour time zone. */
/** When less than this is left after the :57:50 mark, the show runs on to its closing ID (no ID just before the closing ID). */
export const CLOCK_TAIL_NO_ID_SEC = 8 * 60;

export function nextClockBoundary(s: number): { atSec: number; tier: 'clock-mid' | 'clock-short' } {
  if (s < CLOCK_MID_SEC) return { atSec: CLOCK_MID_SEC, tier: 'clock-mid' };
  if (s < CLOCK_SHORT_SEC) return { atSec: CLOCK_SHORT_SEC, tier: 'clock-short' };
  return { atSec: HOUR + CLOCK_MID_SEC, tier: 'clock-mid' };
}

export function buildAlexJonesSegments(ep: EpisodeInfo, breaks: BreakSource, startMs: number, opts: BuildOpts = {}): PodcastPlan {
  if (!Number.isFinite(ep.durationSec) || ep.durationSec <= 0) throw new Error(`buildAlexJonesSegments: invalid durationSec ${ep.durationSec}`);
  const from = opts.fromSec ?? 0;
  const to = opts.toSec ?? ep.durationSec;
  if (!(from >= 0 && to > from && to <= ep.durationSec)) throw new Error(`buildAlexJonesSegments: bad range ${from}-${to} of ${ep.durationSec}`);
  const segments: PlanSegment[] = [];
  let t = startMs;
  let talkDone = from;
  let nBreaks = 0;
  while (talkDone < to) {
    const s = (t / 1000) % HOUR;
    const b = nextClockBoundary(s);
    let chunk = Math.min(to - talkDone, b.atSec - s);
    if (b.tier === 'clock-short' && to >= ep.durationSec && ep.durationSec - (talkDone + chunk) > 0 && ep.durationSec - (talkDone + chunk) < CLOCK_TAIL_NO_ID_SEC) chunk = to - talkDone; // a short tail runs on into the closing ID instead of a second ID
    segments.push({ kind: 'talk', episodeId: ep.id, fromSec: talkDone, toSec: talkDone + chunk });
    talkDone += chunk;
    t += chunk * 1000;
    if (talkDone >= to) break;
    const pick = breaks.pick(b.tier as BreakTier, t);
    segments.push({ kind: 'break', episodeId: ep.id, atSec: talkDone, tier: b.tier, pick });
    t += pick.totalSec * 1000;
    nBreaks++;
    if (opts.stopAfterBreaks !== undefined && nBreaks >= opts.stopAfterBreaks) return { segments, totalSec: Math.round((t - startMs) / 1000), cursorSec: talkDone };
  }
  const whole = to >= ep.durationSec;
  const tier: BreakTier | null = whole ? 'closing' : (opts.closing ?? 'bumper') === 'bumper' ? 'cut' : null;
  if (tier) {
    const pick = breaks.pick(tier, t);
    segments.push({ kind: 'break', episodeId: ep.id, atSec: to, tier, pick });
    t += pick.totalSec * 1000;
  }
  return { segments, totalSec: Math.round((t - startMs) / 1000), cursorSec: talkDone };
}
