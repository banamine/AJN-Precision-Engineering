// AJN On Air Phase 2 (+Phase 3 options): split one podcast episode into talk parts and music breaks.
// Pure TypeScript. Positions are exact seconds into the episode (no silence detection: browsers block it for these hosts).
import { MusicPicker, type BreakPick, type BreakTier } from './musicPicker';

export interface EpisodeInfo { id: string; title: string; durationSec: number }

export type PlanSegment =
  | { kind: 'talk'; episodeId: string; fromSec: number; toSec: number }
  | { kind: 'break'; episodeId: string; atSec: number; tier: BreakTier; pick: BreakPick };

export interface BreakPoint { atSec: number; tier: BreakTier }

const MIN = 60;

/**
 * Where the mid-episode breaks go, by episode length:
 *  under 20 min: none; 20-44 min: one at 50%; 45-75 min: two at 33% and 66%;
 *  76-120 min: three at 25%, 50%, 75%; over 120 min: equal chapters of 40-45 min, a chapter break between each.
 * Every episode also gets a closing bumper (see buildPodcastSegments), which is not listed here.
 */
export function planBreakPoints(durationSec: number): BreakPoint[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0) throw new Error(`planBreakPoints: invalid durationSec ${durationSec}`);
  const d = durationSec;
  const at = (fractions: number[], tier: BreakTier): BreakPoint[] => fractions.map((f) => ({ atSec: Math.round(d * f), tier }));
  if (d < 20 * MIN) return [];
  if (d < 45 * MIN) return at([1 / 2], 'mid');
  if (d <= 75 * MIN) return at([1 / 3, 2 / 3], 'mid');
  if (d <= 120 * MIN) return at([1 / 4, 1 / 2, 3 / 4], 'mid');
  const chapters = Math.ceil(d / (45 * MIN));
  const pts: BreakPoint[] = [];
  for (let k = 1; k < chapters; k++) pts.push({ atSec: Math.round((d * k) / chapters), tier: 'chapter' });
  return pts;
}

/**
 * Phase 3 options, so the day planner can cut a show at a pinned slot and resume it later. All optional;
 * with no options the behavior is exactly the Phase 2 behavior (whole episode, closing bumper).
 *  fromSec: start here (resume).  toSec: stop talking here (default: the end).
 *  stopAfterBreaks: stop right after this many mid-episode breaks (no closing bumper).
 *  closing: when the part ends at toSec, 'bumper' adds a closing bumper (default), 'none' adds nothing.
 */
export interface BuildOpts { fromSec?: number; toSec?: number; stopAfterBreaks?: number; closing?: 'bumper' | 'none' }

export interface PodcastPlan {
  segments: PlanSegment[]; midBreaks: number; totalSec: number; endMs: number;
  /** Episode position where this part stopped (the resume point). The episode end when the whole episode was planned. */
  cursorSec: number;
}

/**
 * Plan for one standard podcast (or one part of it) starting at startMs: talk, break, talk, ..., talk, closing bumper.
 * The picker is called in order, so its repeat/spacing history follows the real play order.
 */
export function buildPodcastSegments(ep: EpisodeInfo, picker: MusicPicker, startMs: number, opts: BuildOpts = {}): PodcastPlan {
  const from = opts.fromSec ?? 0;
  const to = opts.toSec ?? ep.durationSec;
  if (!(from >= 0 && to > from && to <= ep.durationSec)) throw new Error(`buildPodcastSegments: bad range ${from}-${to} of ${ep.durationSec}`);
  const points = planBreakPoints(ep.durationSec).filter((p) => p.atSec > from && p.atSec <= to);
  const segments: PlanSegment[] = [];
  let t = startMs;
  let pos = from;
  let breaks = 0;
  const push = (toSec: number) => {
    if (toSec <= pos) return;
    segments.push({ kind: 'talk', episodeId: ep.id, fromSec: pos, toSec });
    t += (toSec - pos) * 1000;
    pos = toSec;
  };
  const done = (): PodcastPlan => ({ segments, midBreaks: breaks, totalSec: Math.round((t - startMs) / 1000), endMs: t, cursorSec: pos });
  for (const p of points) {
    push(p.atSec);
    const pick = picker.pick(p.tier, t);
    segments.push({ kind: 'break', episodeId: ep.id, atSec: p.atSec, tier: p.tier, pick });
    t += pick.totalSec * 1000;
    breaks++;
    if (opts.stopAfterBreaks !== undefined && breaks >= opts.stopAfterBreaks) return done();
  }
  push(to);
  if ((opts.closing ?? 'bumper') === 'bumper') {
    const pick = picker.pick('bumper', t);
    segments.push({ kind: 'break', episodeId: ep.id, atSec: to, tier: 'bumper', pick });
    t += pick.totalSec * 1000;
  }
  return done();
}
