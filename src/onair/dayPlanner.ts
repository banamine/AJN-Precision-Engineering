// AJN On Air Phase 3: the 24-hour day planner (05:00 Denver to 05:00 Denver).
// Pure TypeScript: no audio, no network, no DOM, no wall clock. Everything it needs comes in through DayInputs.
//
// The day:  05:00-18:00 morning loop (fresh podcasts)  |  18:00-23:00 evening (current AJN shows, then the weekday specialty show)
//           23:00-05:00 overnight cycles (songs, then Paul Harvey clip + station ID + news clip).
// Pinned slots: five Rush "On This Day" clips (07:30, 10:30, 14:00, 18:30, 22:00) and the two daypart changes (18:00, 23:00).
// Soft slide: a pinned slot may start up to 5 minutes early or 15 minutes late. Nothing is cut to hit a pin if a break
// boundary lands inside that window: the planner stops the running show at its break and resumes it after the slot.
// Only when no break lands inside the window does it cut in mid-talk (flagged "cut-in", with a bumper). Never dead air:
// when a queue runs out, music fills until the next pin.
import { MusicPicker, makeRng, DEFAULT_SOURCE_WEIGHTS, TIERS, STATION_ID_SEC, PAUL_HARVEY_FILLER_SEC, type BreakPick, type BreakTier } from './musicPicker';
import type { MusicTrack } from './musicLibrary';
import { buildPodcastSegments, planBreakPoints, type BuildOpts, type EpisodeInfo, type PodcastPlan } from './breakPlanner';
import { buildAlexJonesSegments, nextClockBoundary } from './alexJonesClock';
import { denverMs, denverParts, hhmm, weekdayOfDateKey } from './denverClock';
import { specialtyFor, type SpecialtyKey } from './weekdayRotation';

export const SLIDE_EARLY_SEC = 5 * 60;
export const SLIDE_LATE_SEC = 15 * 60;
export const OVERNIGHT_MIN_SONG_SEC = 42 * 60;
export const DAY_START: [number, number] = [5, 0];
export const EVENING_START: [number, number] = [18, 0];
export const OVERNIGHT_START: [number, number] = [23, 0];
/** Rush "On This Day" pinned slots (Denver hour, minute), in order. */
export const RUSH_PIN_TIMES: [number, number][] = [[7, 30], [10, 30], [14, 0], [18, 30], [22, 0]];
/** Estimates use each break's target length; real picks differ a little, so the planner aims this far inside the late edge of the window. */
export const ESTIMATE_MARGIN_SEC = 3 * 60;
/** A cut-in is never placed closer than this to either end of an episode. */
const CUT_MARGIN_SEC = 30;

export type Phase = 'morning' | 'evening' | 'overnight';
export type ShowKind = 'standard' | 'alex-jones';
export interface TalkShow { id: string; name: string; kind: ShowKind; episode: EpisodeInfo }
export interface Clip { id: string; name: string; durationSec: number }

export interface DayInputs {
  /** The broadcast day's start date in Denver, "YYYY-MM-DD". The day runs 05:00 that date to 05:00 the next date. */
  dateKey: string;
  /** Fresh podcasts for 05:00-18:00, in play order (derive from dailyLoopSources + the daily edition). */
  morningLoop: readonly TalkShow[];
  /** Current AJN / War Room shows for 18:00 on, in play order. */
  eveningShows: readonly TalkShow[];
  /** Specialty shows by key; the one for the weekday follows the evening shows. */
  specialty: Partial<Record<SpecialtyKey, readonly TalkShow[]>>;
  /** Five Rush clips, one per pinned slot. null = no episode for that slot today (it is skipped and reported). */
  rushSlots: readonly (Clip | null)[];
  paulHarvey: readonly Clip[];
  news: readonly Clip[];
  music: {
    tracks: readonly MusicTrack[]; genres: ReadonlySet<string>;
    /** Chance per source tag that a break draws from it (default: 0.5 for the app library's Pop & Hits pool, about 35-40% of songs). */
    sourceWeights?: Readonly<Record<string, number>>;
  };
  /**
   * Backup when no archive music can be planned at all (empty or unusable library): the break becomes a Live 109 stretch of the
   * same length, labelled as a backup, stations alternating. Leave undefined to fall back to a Paul Harvey clip instead.
   * (Songs that fail to LOAD while playing are handled at run time by musicFailover.ts.)
   */
  backup?: { stations: readonly string[] };
  /** Seed for the random choices. Default: a hash of dateKey, so the same day always plans the same way. */
  seed?: number;
}

export type EntryKind = 'talk' | 'music' | 'clip' | 'station-id';
export interface DayEntry {
  startMs: number; endMs: number; phase: Phase; kind: EntryKind; label: string;
  showId?: string; fromSec?: number; toSec?: number;
  tier?: BreakTier; tracks?: string[]; relaxed?: string[];
  /** clip roles: 'rush-on-this-day' | 'paul-harvey' | 'paul-harvey-fallback' | 'news'. music roles: 'break' | 'bridge' | 'overnight-run' */
  role?: string;
  /** Live backup entries only: the station to tune. */
  station?: string;
}
export interface SlideRecord { label: string; pinMs: number; firedMs: number; slideSec: number }
export interface DayPlan {
  dateKey: string; weekday: number; specialty: SpecialtyKey; startMs: number; endMs: number;
  entries: DayEntry[]; slides: SlideRecord[]; warnings: string[];
  /** Shows (or parts of shows) that did not get played today. */
  unplayed: { phase: Phase; showId: string; remainingSec: number }[];
}

const hash32 = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

// ---------------------------------------------------------------------------------------------------------------------
// Estimate: where a show's breaks will land, using each tier's target length (no picker, no randomness).

const breakEstSec = (tier: BreakTier): number => TIERS[tier].targetSec + (TIERS[tier].stationId ? STATION_ID_SEC : 0);

interface Estimate {
  endMs: number;
  /** Time at which each mid-episode break has finished; afterBreaks = how many breaks were counted. */
  boundaries: { tMs: number; afterBreaks: number }[];
  /** Stretches of talk, with the episode position where each begins. */
  talk: { fromMs: number; toMs: number; fromPos: number }[];
}

export function estimateShow(show: TalkShow, cursorSec: number, startMs: number): Estimate {
  const dur = show.episode.durationSec;
  const boundaries: Estimate['boundaries'] = [];
  const talk: Estimate['talk'] = [];
  let t = startMs;
  let pos = cursorSec;
  if (show.kind === 'alex-jones') {
    let n = 0;
    while (pos < dur) {
      const s = (t / 1000) % 3600;
      const b = nextClockBoundary(s);
      const chunk = Math.min(dur - pos, b.atSec - s);
      talk.push({ fromMs: t, toMs: t + chunk * 1000, fromPos: pos });
      pos += chunk; t += chunk * 1000;
      if (pos >= dur) break;
      t += breakEstSec(b.tier) * 1000; n++;
      boundaries.push({ tMs: t, afterBreaks: n });
    }
  } else {
    let n = 0;
    for (const p of planBreakPoints(dur).filter((q) => q.atSec > cursorSec)) {
      talk.push({ fromMs: t, toMs: t + (p.atSec - pos) * 1000, fromPos: pos });
      t += (p.atSec - pos) * 1000 + breakEstSec(p.tier) * 1000; pos = p.atSec; n++;
      boundaries.push({ tMs: t, afterBreaks: n });
    }
    talk.push({ fromMs: t, toMs: t + (dur - pos) * 1000, fromPos: pos });
    t += (dur - pos) * 1000;
  }
  t += breakEstSec('bumper') * 1000;
  return { endMs: t, boundaries, talk };
}

export type CutPlan = { kind: 'full' } | { kind: 'boundary'; stopAfterBreaks: number } | { kind: 'cut-in'; toSec: number };

/** Decide how to run a show so it does not run past a pin by more than the soft-slide window. */
export function chooseCut(est: Estimate, pinMs: number, cursorSec: number, durSec: number): CutPlan {
  const lateEdge = pinMs + (SLIDE_LATE_SEC - ESTIMATE_MARGIN_SEC) * 1000;
  if (est.endMs <= lateEdge) return { kind: 'full' };
  const inWindow = est.boundaries.filter((b) => b.tMs >= pinMs - SLIDE_EARLY_SEC * 1000 && b.tMs <= lateEdge);
  if (inWindow.length) {
    const best = inWindow.reduce((m, b) => (Math.abs(b.tMs - pinMs) < Math.abs(m.tMs - pinMs) ? b : m));
    return { kind: 'boundary', stopAfterBreaks: best.afterBreaks };
  }
  const span = est.talk.find((s) => s.fromMs <= pinMs && pinMs < s.toMs);
  if (!span) {
    // The pin falls inside a break: stop at the end of that break.
    const next = est.boundaries.find((b) => b.tMs >= pinMs);
    return next ? { kind: 'boundary', stopAfterBreaks: next.afterBreaks } : { kind: 'full' };
  }
  const pos = Math.round(span.fromPos + (pinMs - span.fromMs) / 1000);
  if (pos > durSec - CUT_MARGIN_SEC) return { kind: 'full' };
  return { kind: 'cut-in', toSec: Math.max(pos, cursorSec + CUT_MARGIN_SEC) };
}

// ---------------------------------------------------------------------------------------------------------------------

type Pin =
  | { ms: number; kind: 'daypart'; phase: 'evening' | 'overnight'; label: string }
  | { ms: number; kind: 'rush'; slot: number; label: string }
  | { ms: number; kind: 'end'; label: string };

interface QueueItem { show: TalkShow; cursorSec: number }

export function planDay(inp: DayInputs): DayPlan {
  const startMs = denverMs(inp.dateKey, DAY_START[0], DAY_START[1]);
  const endMs = denverMs(inp.dateKey, 24 + DAY_START[0], DAY_START[1]);
  const weekday = weekdayOfDateKey(inp.dateKey);
  const specialtyKey = specialtyFor(weekday);
  const picker = new MusicPicker(inp.music.tracks, inp.music.genres, makeRng(inp.seed ?? hash32(inp.dateKey)), inp.music.sourceWeights ?? DEFAULT_SOURCE_WEIGHTS);
  const entries: DayEntry[] = [];
  const slides: SlideRecord[] = [];
  const warnings: string[] = [];
  const unplayed: DayPlan['unplayed'] = [];

  const pins: Pin[] = [
    ...RUSH_PIN_TIMES.map(([h, m], slot): Pin => ({ ms: denverMs(inp.dateKey, h, m), kind: 'rush', slot, label: `Rush slot ${slot + 1} (${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')})` })),
    { ms: denverMs(inp.dateKey, EVENING_START[0], EVENING_START[1]), kind: 'daypart', phase: 'evening', label: 'Evening start (18:00)' } as Pin,
    { ms: denverMs(inp.dateKey, OVERNIGHT_START[0], OVERNIGHT_START[1]), kind: 'daypart', phase: 'overnight', label: 'Overnight start (23:00)' } as Pin,
    { ms: endMs, kind: 'end', label: 'Day end (05:00)' } as Pin,
  ].sort((a, b) => a.ms - b.ms);

  let t = startMs;
  let phase = 'morning' as Phase;
  let queue: QueueItem[] = inp.morningLoop.map((show) => ({ show, cursorSec: 0 }));
  let pinIdx = 0;
  let bridgeWarned = false;
  let backupIdx = 0;
  const backupWarned = new Set<Phase>();
  let phIdx = inp.paulHarvey.length ? hash32(inp.dateKey + 'ph') % inp.paulHarvey.length : 0;
  let newsIdx = inp.news.length ? hash32(inp.dateKey + 'news') % inp.news.length : 0;

  const add = (e: Omit<DayEntry, 'phase'>): void => { entries.push({ ...e, phase }); t = e.endMs; };

  const addBreak = (pick: BreakPick, role: string, label: string, showId?: string): void => {
    if (pick.fallback === 'paul-harvey' && inp.backup && inp.backup.stations.length) {
      const station = inp.backup.stations[backupIdx++ % inp.backup.stations.length];
      if (!backupWarned.has(phase)) { backupWarned.add(phase); warnings.push(`${phase}: no archive music could be planned, Live 109 backup (${station}) used for music breaks`); }
      add({ startMs: t, endMs: t + TIERS[pick.tier].targetSec * 1000, kind: 'music', role: 'backup-live-109', label: `Live 109 backup: ${station}`, showId, tier: pick.tier, station, relaxed: pick.relaxed });
    } else if (pick.fallback === 'paul-harvey') {
      add({ startMs: t, endMs: t + PAUL_HARVEY_FILLER_SEC * 1000, kind: 'clip', role: 'paul-harvey-fallback', label: 'Paul Harvey (no usable song)', showId, tier: pick.tier, relaxed: pick.relaxed });
    } else {
      const songSec = pick.tracks.reduce((a, x) => a + (x.durationSec as number), 0);
      add({ startMs: t, endMs: t + songSec * 1000, kind: 'music', role, label, showId, tier: pick.tier, tracks: pick.tracks.map((x) => x.id), relaxed: pick.relaxed });
    }
    if (pick.stationId) add({ startMs: t, endMs: t + STATION_ID_SEC * 1000, kind: 'station-id', label: 'Station ID', showId });
  };

  const addPlan = (show: TalkShow, plan: PodcastPlan): void => {
    for (const seg of plan.segments) {
      if (seg.kind === 'talk') {
        add({ startMs: t, endMs: t + (seg.toSec - seg.fromSec) * 1000, kind: 'talk', label: `${show.name}: ${show.episode.title}`, showId: show.id, fromSec: seg.fromSec, toSec: seg.toSec });
      } else {
        addBreak(seg.pick, 'break', `Music (${seg.tier})`, show.id);
      }
    }
  };

  const runShow = (item: QueueItem, opts: BuildOpts): void => {
    const build = item.show.kind === 'alex-jones' ? buildAlexJonesSegments : buildPodcastSegments;
    const plan = build(item.show.episode, picker, t, { fromSec: item.cursorSec, ...opts });
    addPlan(item.show, plan);
    item.cursorSec = plan.cursorSec;
  };

  const clipEntry = (clip: Clip, role: string, label: string): void =>
    add({ startMs: t, endMs: t + clip.durationSec * 1000, kind: 'clip', role, label, showId: clip.id });

  const enterPhase = (p: 'evening' | 'overnight'): void => {
    for (const q of queue) if (q.cursorSec < q.show.episode.durationSec) unplayed.push({ phase, showId: q.show.id, remainingSec: Math.round(q.show.episode.durationSec - q.cursorSec) });
    phase = p;
    bridgeWarned = false;
    if (p === 'evening') {
      const spec = inp.specialty[specialtyKey] ?? [];
      if (!spec.length) warnings.push(`no episodes supplied for the weekday specialty "${specialtyKey}": the evening gap is filled with music`);
      queue = [...inp.eveningShows, ...spec].map((show) => ({ show, cursorSec: 0 }));
    } else queue = [];
  };

  const firePin = (pin: Pin): boolean => {
    const slideSec = Math.round((t - pin.ms) / 1000);
    if (pin.kind === 'end') return true;
    slides.push({ label: pin.label, pinMs: pin.ms, firedMs: t, slideSec });
    if (slideSec > SLIDE_LATE_SEC || slideSec < -SLIDE_EARLY_SEC) warnings.push(`${pin.label} fired ${Math.round(slideSec / 60)} min from its time (window is -${SLIDE_EARLY_SEC / 60}/+${SLIDE_LATE_SEC / 60})`);
    if (pin.kind === 'daypart') { enterPhase(pin.phase); return false; }
    const clip = inp.rushSlots[pin.slot] ?? null;
    if (!clip) { warnings.push(`${pin.label}: no Rush "On This Day" episode for today, slot skipped`); return false; }
    clipEntry(clip, 'rush-on-this-day', `Rush Limbaugh, On This Day: ${clip.name}`);
    addBreak(picker.pick('bumper', t), 'break', 'Music (bumper)');
    return false;
  };

  const bridge = (pinMs: number): void => {
    if (!bridgeWarned) { warnings.push(`${phase}: show queue ran out at ${hhmm(t)}, music fills until the next pinned slot`); bridgeWarned = true; }
    const gap = (pinMs - SLIDE_EARLY_SEC * 1000 - t) / 1000;
    addBreak(picker.pick(gap >= 600 ? 'mid' : 'bumper', t), 'bridge', 'Music (fill)');
  };

  const overnightCycle = (): void => {
    let songSec = 0;
    while (songSec < OVERNIGHT_MIN_SONG_SEC) {
      if (t >= endMs - SLIDE_EARLY_SEC * 1000) break; // no new song run after 04:55: the cycle finishes with its clips
      const startT = t;
      addBreak(picker.pick('mid', t), 'overnight-run', 'Music (overnight)');
      songSec += (t - startT) / 1000;
    }
    if (inp.paulHarvey.length) { const c = inp.paulHarvey[phIdx++ % inp.paulHarvey.length]; clipEntry(c, 'paul-harvey', `Paul Harvey: ${c.name}`); }
    else warnings.push('overnight: no Paul Harvey clips supplied, cycle has no clip');
    add({ startMs: t, endMs: t + STATION_ID_SEC * 1000, kind: 'station-id', label: 'Station ID' });
    if (inp.news.length) { const c = inp.news[newsIdx++ % inp.news.length]; clipEntry(c, 'news', `News: ${c.name}`); }
    else warnings.push('overnight: no news clips supplied, cycle has no news clip');
  };

  for (let guard = 0; guard < 5000; guard++) {
    const pin = pins[pinIdx];
    if (!pin) break;
    if (t >= pin.ms - SLIDE_EARLY_SEC * 1000) { const stop = firePin(pin); pinIdx++; if (stop) break; continue; }
    if (phase === 'overnight') { overnightCycle(); continue; }
    while (queue.length && queue[0].cursorSec >= queue[0].show.episode.durationSec) queue.shift();
    const item = queue[0];
    if (!item) { bridge(pin.ms); continue; }
    if (!(item.show.episode.durationSec > 0)) { warnings.push(`${item.show.name}: episode has no usable length, skipped`); queue.shift(); continue; }
    const cut = chooseCut(estimateShow(item.show, item.cursorSec, t), pin.ms, item.cursorSec, item.show.episode.durationSec);
    if (cut.kind === 'full') { runShow(item, {}); queue.shift(); }
    else if (cut.kind === 'boundary') runShow(item, { stopAfterBreaks: cut.stopAfterBreaks });
    else {
      warnings.push(`cut-in: ${item.show.name} cut mid-talk near ${hhmm(pin.ms)} for ${pin.label} (no break fell inside the slide window); ${pin.kind === 'rush' ? 'it resumes afterwards' : 'the rest of it is not played today'}`);
      runShow(item, { toSec: cut.toSec, closing: 'bumper' });
    }
    // A part stopped for a daypart change is not resumed: enterPhase records the leftover as unplayed.
  }
  for (const q of queue) if (q.cursorSec < q.show.episode.durationSec) unplayed.push({ phase, showId: q.show.id, remainingSec: Math.round(q.show.episode.durationSec - q.cursorSec) });
  return { dateKey: inp.dateKey, weekday, specialty: specialtyKey, startMs, endMs, entries, slides, warnings, unplayed };
}

// ---------------------------------------------------------------------------------------------------------------------
// Text output (the 24-hour dry run).

const mmss = (sec: number): string => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

export function formatDayPlan(plan: DayPlan, byId: (id: string) => string = (id) => id): string {
  const lines: string[] = [];
  let lastPhase = '';
  for (const e of plan.entries) {
    if (e.phase !== lastPhase) { lines.push('', `=== ${e.phase.toUpperCase()} ===`); lastPhase = e.phase; }
    const len = mmss((e.endMs - e.startMs) / 1000);
    const extra = e.kind === 'talk' ? ` [${mmss(e.fromSec as number)}-${mmss(e.toSec as number)}]` : e.tracks ? ` [${e.tracks.join(', ')}]` : '';
    const flag = e.relaxed && e.relaxed.length ? ` (relaxed: ${e.relaxed.join(', ')})` : '';
    lines.push(`${hhmm(e.startMs)}  ${e.kind.padEnd(10)} ${len.padStart(6)}  ${e.label}${extra}${flag}`);
  }
  void byId;
  return lines.join('\n');
}

export interface DaySummary {
  totalMin: number; talkMin: number; musicMin: number; clipMin: number; idCount: number;
  songsPlayed: number; distinctSongs: number; popSongs: number; backupMin: number; relaxedBreaks: number;
  firstStart: string; lastEnd: string;
}
export function summarizeDay(plan: DayPlan): DaySummary {
  const min = (k: EntryKind) => Math.round(plan.entries.filter((e) => e.kind === k).reduce((a, e) => a + (e.endMs - e.startMs), 0) / 60000);
  const songs = plan.entries.flatMap((e) => e.tracks ?? []);
  const first = plan.entries[0]; const last = plan.entries[plan.entries.length - 1];
  return {
    totalMin: Math.round(((last?.endMs ?? plan.startMs) - plan.startMs) / 60000), talkMin: min('talk'), musicMin: min('music'), clipMin: min('clip'),
    idCount: plan.entries.filter((e) => e.kind === 'station-id').length, songsPlayed: songs.length, distinctSongs: new Set(songs).size, popSongs: songs.filter((id) => id.startsWith('pop::')).length,
    backupMin: Math.round(plan.entries.filter((e) => e.role === 'backup-live-109').reduce((a, e) => a + (e.endMs - e.startMs), 0) / 60000),
    relaxedBreaks: plan.entries.filter((e) => e.relaxed && e.relaxed.length).length,
    firstStart: first ? hhmm(first.startMs) : '-', lastEnd: last ? hhmm(last.endMs) : '-',
  };
}
export { denverParts };
