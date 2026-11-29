// AJN On Air Phase 2 (+Phase 3 options): the Alex Jones affiliate clock (Alex Jones shows only).
// :00-:29 talk | :29 music (about 4 min) | talk | :57:50 short music + 10 s station ID | talk resumes in the next hour.
// Talk time only advances while talk plays, so the episode resumes where it stopped. The clock is tied to wall time, so a
// song that runs a little long shortens the next talk part, it never moves the next break.
import { MusicPicker, type BreakTier } from './musicPicker';
import type { BuildOpts, EpisodeInfo, PlanSegment, PodcastPlan } from './breakPlanner';

const HOUR = 3600;
const CLOCK_MID_SEC = 29 * 60;
const CLOCK_SHORT_SEC = 57 * 60 + 50;

/** Next clock break strictly after second-of-hour s. Hour boundaries are the same in every whole-hour time zone. */
export function nextClockBoundary(s: number): { atSec: number; tier: BreakTier } {
  if (s < CLOCK_MID_SEC) return { atSec: CLOCK_MID_SEC, tier: 'clock-mid' };
  if (s < CLOCK_SHORT_SEC) return { atSec: CLOCK_SHORT_SEC, tier: 'clock-short' };
  return { atSec: HOUR + CLOCK_MID_SEC, tier: 'clock-mid' };
}

export function buildAlexJonesSegments(ep: EpisodeInfo, picker: MusicPicker, startMs: number, opts: BuildOpts = {}): PodcastPlan {
  if (!Number.isFinite(ep.durationSec) || ep.durationSec <= 0) throw new Error(`buildAlexJonesSegments: invalid durationSec ${ep.durationSec}`);
  const from = opts.fromSec ?? 0;
  const to = opts.toSec ?? ep.durationSec;
  if (!(from >= 0 && to > from && to <= ep.durationSec)) throw new Error(`buildAlexJonesSegments: bad range ${from}-${to} of ${ep.durationSec}`);
  const segments: PlanSegment[] = [];
  let t = startMs;
  let talkDone = from;
  let midBreaks = 0;
  const done = (): PodcastPlan => ({ segments, midBreaks, totalSec: Math.round((t - startMs) / 1000), endMs: t, cursorSec: talkDone });
  while (talkDone < to) {
    const s = (t / 1000) % HOUR;
    const b = nextClockBoundary(s);
    const room = b.atSec - s;
    const chunk = Math.min(to - talkDone, room);
    segments.push({ kind: 'talk', episodeId: ep.id, fromSec: talkDone, toSec: talkDone + chunk });
    talkDone += chunk;
    t += chunk * 1000;
    if (talkDone >= to) break;
    const pick = picker.pick(b.tier, t);
    segments.push({ kind: 'break', episodeId: ep.id, atSec: talkDone, tier: b.tier, pick });
    midBreaks++;
    t += pick.totalSec * 1000;
    if (opts.stopAfterBreaks !== undefined && midBreaks >= opts.stopAfterBreaks) return done();
  }
  if ((opts.closing ?? 'bumper') === 'bumper') {
    const closing = picker.pick('bumper', t);
    segments.push({ kind: 'break', episodeId: ep.id, atSec: to, tier: 'bumper', pick: closing });
    t += closing.totalSec * 1000;
  }
  return done();
}
