// AJN On Air: split one episode into talk parts and the spoken breaks between shows. No music.
// Pure TypeScript. Positions are exact seconds into the episode.
// Podcasts play straight through (no mid-episode breaks). A break comes after a show ends ('closing': station ID + one Paul Harvey clip),
// where a show is cut for a pinned slot ('cut': station ID), and on the Alex Jones clock (see alexJonesClock.ts).
export interface EpisodeInfo { id: string; title: string; durationSec: number }

export type BreakTier = 'closing' | 'cut' | 'rush-after' | 'clock-mid' | 'clock-short';
export interface BreakClip { id: string; name: string; durationSec: number }
export type BreakItem = { kind: 'station-id'; sec: number } | { kind: 'clip'; role: 'paul-harvey' | 'news'; clip: BreakClip };
export interface PlannedBreak { tier: BreakTier; items: BreakItem[]; totalSec: number }
/** Hands out the real clips for a break, in play order. The day planner implements it (so Paul Harvey and news clips never repeat within a day). */
export interface BreakSource { pick(tier: BreakTier, tMs: number): PlannedBreak }

export type PlanSegment =
  | { kind: 'talk'; episodeId: string; fromSec: number; toSec: number }
  | { kind: 'break'; episodeId: string; atSec: number; tier: BreakTier; pick: PlannedBreak };

export interface BreakPoint { atSec: number; tier: BreakTier }
/** Mid-episode breaks were removed: every episode plays straight through. */
export function planBreakPoints(durationSec: number): BreakPoint[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0) throw new Error(`planBreakPoints: invalid durationSec ${durationSec}`);
  return [];
}

/** from/to: the part of the episode to play (default the whole). closing: what follows a part that ends at `toSec` ('bumper' = station ID only, 'none' = nothing); a whole episode always gets its closing break. */
export interface BuildOpts { fromSec?: number; toSec?: number; closing?: 'bumper' | 'none'; /** Alex Jones clock only: stop right after this many clock breaks (no closing break). */ stopAfterBreaks?: number }

export interface PodcastPlan {
  segments: PlanSegment[]; totalSec: number;
  /** Episode position where this part stopped (the resume point). The episode end when the whole episode was planned. */
  cursorSec: number;
}

export function buildPodcastSegments(ep: EpisodeInfo, breaks: BreakSource, startMs: number, opts: BuildOpts = {}): PodcastPlan {
  const from = opts.fromSec ?? 0;
  const to = opts.toSec ?? ep.durationSec;
  if (!(from >= 0 && to > from && to <= ep.durationSec)) throw new Error(`buildPodcastSegments: bad range ${from}-${to} of ${ep.durationSec}`);
  const segments: PlanSegment[] = [{ kind: 'talk', episodeId: ep.id, fromSec: from, toSec: to }];
  let total = to - from;
  const whole = to >= ep.durationSec;
  const tier: BreakTier | null = whole ? 'closing' : (opts.closing ?? 'bumper') === 'bumper' ? 'cut' : null;
  if (tier) {
    const pick = breaks.pick(tier, startMs + total * 1000);
    segments.push({ kind: 'break', episodeId: ep.id, atSec: to, tier, pick });
    total += pick.totalSec;
  }
  return { segments, totalSec: Math.round(total), cursorSec: to };
}
