// AJN On Air: the 24-hour day planner (05:00 Denver to 05:00 Denver). NO MUSIC.
// Pure TypeScript: no audio, no network, no DOM, no wall clock. Everything it needs comes in through DayInputs.
//
// The day:  05:00-18:00 morning loop (fresh podcasts)  |  18:00-23:00 evening (current AJN shows, then the weekday specialty show)
//           23:00-05:00 overnight (old-time radio, Paul Harvey clip, station ID, news clip, repeat).
// Pinned slots: five Rush "On This Day" clips (07:30, 10:30, 14:00, 18:30, 22:00) and the two daypart changes (18:00, 23:00).
// Soft slide: a pinned slot may start up to 5 minutes early or 15 minutes late. When a show would run past the window the planner stops it at an
// Alex Jones clock break if one falls inside the window, otherwise it cuts in mid-talk (flagged "cut-in") and resumes the rest after the slot.
// Gaps (no fresh podcast, an evening that is not full, the overnight hours) are filled with old-time radio episodes chosen by LENGTH so the
// next pinned slot lands in its window; a gap too short for one episode gets a short sequence of Paul Harvey, news and station ID.
// Never dead air without a warning: if a gap cannot be filled from real clips, the plan says so.
import { buildPodcastSegments, type BreakItem, type BreakSource, type BreakTier, type EpisodeInfo, type PlannedBreak, type PodcastPlan } from './breakPlanner';
import { buildAlexJonesSegments, nextClockBoundary, CLOCK_TAIL_NO_ID_SEC } from './alexJonesClock';
import { denverMs, denverParts, hhmm, weekdayOfDateKey } from './denverClock';
import { specialtyFor, type SpecialtyKey } from './weekdayRotation';

export const SLIDE_EARLY_SEC = 5 * 60;
export const SLIDE_LATE_SEC = 15 * 60;
export const STATION_ID_SEC = 10;
export const DAY_START: [number, number] = [5, 0];
export const EVENING_START: [number, number] = [18, 0];
export const OVERNIGHT_START: [number, number] = [23, 0];
/** Rush "On This Day" pinned slots (Denver hour, minute), in order. */
export const RUSH_PIN_TIMES: [number, number][] = [[7, 30], [10, 30], [14, 0], [18, 30], [22, 0]];
/** Planner estimates are exact (real clip lengths); this small margin keeps a unit from ending a hair past the late edge. */
export const ESTIMATE_MARGIN_SEC = 60;
/** A cut-in is never placed closer than this to either end of an episode. */
const CUT_MARGIN_SEC = 30;

export type Phase = 'morning' | 'evening' | 'overnight';
export type ShowKind = 'standard' | 'alex-jones';
export interface TalkShow { id: string; name: string; kind: ShowKind; episode: EpisodeInfo }
export interface Clip { id: string; name: string; durationSec: number }
export type OtrFamilyKey = 'suspense' | 'cbs' | 'dimx' | 'backup';
export interface OtrClip extends Clip { family: OtrFamilyKey }

export interface DayInputs {
  /** The broadcast day's start date in Denver, "YYYY-MM-DD". The day runs 05:00 that date to 05:00 the next date. */
  dateKey: string;
  /** Fresh podcasts for 05:00-18:00, in play order. */
  morningLoop: readonly TalkShow[];
  /** Current AJN / War Room shows for 18:00 on, in play order. */
  eveningShows: readonly TalkShow[];
  /** Specialty shows by key; the one for the weekday follows the evening shows. */
  specialty: Partial<Record<SpecialtyKey, readonly TalkShow[]>>;
  /** Five Rush clips, one per pinned slot. null = no episode for that slot today (it is skipped and reported). */
  rushSlots: readonly (Clip | null)[];
  /** Paul Harvey and news clips in today's rotated order (see rotation.ts): the planner takes them in order and never uses one twice in a day. */
  paulHarvey: readonly Clip[];
  news: readonly Clip[];
  /** Old-time radio episodes in today's rotated order. Main families first choice; 'backup' only when the main three are used up. */
  otr: readonly OtrClip[];
  /** Whole live concerts, in today's rotated order. `durationSec` is the full planned length of the concert (all tracks). Only ever placed in evening or overnight gaps, and never cut. */
  concerts?: readonly Clip[];
  /** Station ID length in seconds (default 10). The adapter picks the real file. */
  stationIdSec?: number;
}

/** Concerts are allowed only in these phases: never in the morning loop or the daytime. */
export const CONCERT_PHASES: readonly Phase[] = ['evening', 'overnight'];
export type EntryKind = 'talk' | 'clip' | 'station-id';
export interface DayEntry {
  startMs: number; endMs: number; phase: Phase; kind: EntryKind; label: string;
  showId?: string; fromSec?: number; toSec?: number;
  /** clip roles: 'rush-on-this-day' | 'paul-harvey' | 'news' | 'otr' */
  role?: string;
  /** otr clips: which pick the episode is from. */
  family?: OtrFamilyKey;
}
export interface SlideRecord { label: string; pinMs: number; firedMs: number; slideSec: number }
export interface DayPlan {
  dateKey: string; weekday: number; specialty: SpecialtyKey; startMs: number; endMs: number;
  entries: DayEntry[]; slides: SlideRecord[]; warnings: string[];
  /** Shows (or parts of shows) that did not get played today. */
  unplayed: { phase: Phase; showId: string; remainingSec: number }[];
}

const hash32 = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const avg = (xs: readonly Clip[]): number => (xs.length ? xs.reduce((a, c) => a + c.durationSec, 0) / xs.length : 0);

// ---------------------------------------------------------------------------------------------------------------------
// Estimate: where a show ends, using the average clip length for its breaks (no clips are taken).

interface Estimate {
  endMs: number;
  /** Time at which each mid-show break (Alex Jones clock) has finished; afterBreaks = how many breaks were counted. */
  boundaries: { tMs: number; afterBreaks: number }[];
  /** Stretches of talk, with the episode position where each begins. */
  talk: { fromMs: number; toMs: number; fromPos: number }[];
}
export interface BreakEstimates { closingSec: number; clockMidSec: number; clockShortSec: number }

export function estimateShow(show: TalkShow, cursorSec: number, startMs: number, est: BreakEstimates): Estimate {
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
      let chunk = Math.min(dur - pos, b.atSec - s);
      if (b.tier === 'clock-short' && dur - (pos + chunk) > 0 && dur - (pos + chunk) < CLOCK_TAIL_NO_ID_SEC) chunk = dur - pos;
      talk.push({ fromMs: t, toMs: t + chunk * 1000, fromPos: pos });
      pos += chunk; t += chunk * 1000;
      if (pos >= dur) break;
      t += (b.tier === 'clock-mid' ? est.clockMidSec : est.clockShortSec) * 1000; n++;
      boundaries.push({ tMs: t, afterBreaks: n });
    }
  } else {
    talk.push({ fromMs: t, toMs: t + (dur - pos) * 1000, fromPos: pos });
    t += (dur - pos) * 1000;
  }
  t += est.closingSec * 1000;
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
  const idSec = inp.stationIdSec ?? STATION_ID_SEC;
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
  const gapWarned = new Set<string>();
  const warnOnce = (k: string, msg: string): void => { if (!gapWarned.has(k)) { gapWarned.add(k); warnings.push(msg); } };

  const add = (e: Omit<DayEntry, 'phase'>): void => { entries.push({ ...e, phase }); t = e.endMs; };

  // --- spoken break clips: each Paul Harvey / news / old-time radio clip is used once per day -------------------------
  let phIdx = 0; let newsIdx = 0;
  const phList: Clip[] = inp.paulHarvey.slice(); const newsList: Clip[] = inp.news.slice(); // private copies: gap fill may reorder them, the caller's arrays are never touched
  const usedOtr = new Set<string>();
  const nextPh = (): Clip | null => (phIdx < phList.length ? phList[phIdx++] : null);
  const nextNews = (): Clip | null => (newsIdx < newsList.length ? newsList[newsIdx++] : null);
  /** Gap fill only: the first not-yet-used clip that fits `maxSec`. Clips that are too long are left in the list, never thrown away. */
  const takeFit = (list: readonly Clip[], idx: number, maxSec: number): { clip: Clip; at: number } | null => {
    for (let i = idx; i < list.length; i++) if (list[i].durationSec <= maxSec) return { clip: list[i], at: i };
    return null;
  };
  const phAvg = avg(inp.paulHarvey); const newsAvg = avg(inp.news);
  const estimates: BreakEstimates = { closingSec: idSec + phAvg, clockMidSec: newsAvg || idSec, clockShortSec: idSec };
  const trailerEstSec = idSec + phAvg + newsAvg;

  const idItem: BreakItem = { kind: 'station-id', sec: idSec };
  const clipItem = (role: 'paul-harvey' | 'news', c: Clip): BreakItem => ({ kind: 'clip', role, clip: c });
  const total = (items: BreakItem[]): number => items.reduce((a, i) => a + (i.kind === 'station-id' ? i.sec : i.clip.durationSec), 0);
  const breaks: BreakSource = {
    pick(tier: BreakTier): PlannedBreak {
      const items: BreakItem[] = [];
      if (tier === 'closing') {
        items.push(idItem);
        const c = nextPh();
        if (c) items.push(clipItem('paul-harvey', c)); else warnOnce('ph', `${phase}: the Paul Harvey clips for today are used up, later breaks are a station ID only`);
      } else if (tier === 'clock-mid') {
        const c = nextNews();
        if (c) items.push(clipItem('news', c));
        else { warnOnce('news', `${phase}: the news clips for today are used up, later Alex Jones clock breaks are a station ID only`); items.push(idItem); }
      } else items.push(idItem); // 'cut', 'rush-after', 'clock-short'
      return { tier, items, totalSec: total(items) };
    },
  };

  const addBreak = (pick: PlannedBreak, showId?: string): void => {
    for (const it of pick.items) {
      if (it.kind === 'station-id') add({ startMs: t, endMs: t + it.sec * 1000, kind: 'station-id', label: 'Station ID', showId });
      else add({ startMs: t, endMs: t + it.clip.durationSec * 1000, kind: 'clip', role: it.role, label: it.role === 'news' ? `News: ${it.clip.name}` : `Paul Harvey: ${it.clip.name}`, showId: it.clip.id });
    }
  };

  const addPlan = (show: TalkShow, plan: PodcastPlan): void => {
    for (const seg of plan.segments) {
      if (seg.kind === 'talk') add({ startMs: t, endMs: t + (seg.toSec - seg.fromSec) * 1000, kind: 'talk', label: `${show.name}: ${show.episode.title}`, showId: show.id, fromSec: seg.fromSec, toSec: seg.toSec });
      else addBreak(seg.pick, show.id);
    }
  };

  const runShow = (item: QueueItem, opts: { fromSec?: number; toSec?: number; stopAfterBreaks?: number; closing?: 'bumper' | 'none' }): void => {
    const build = item.show.kind === 'alex-jones' ? buildAlexJonesSegments : buildPodcastSegments;
    const plan = build(item.show.episode, breaks, t, { fromSec: item.cursorSec, ...opts });
    addPlan(item.show, plan);
    item.cursorSec = plan.cursorSec;
  };

  const clipEntry = (clip: Clip, role: string, label: string, family?: OtrFamilyKey): void =>
    add({ startMs: t, endMs: t + clip.durationSec * 1000, kind: 'clip', role, label, showId: clip.id, ...(family ? { family } : {}) });

  const enterPhase = (p: 'evening' | 'overnight'): void => {
    for (const q of queue) if (q.cursorSec < q.show.episode.durationSec) unplayed.push({ phase, showId: q.show.id, remainingSec: Math.round(q.show.episode.durationSec - q.cursorSec) });
    phase = p;
    if (p === 'evening') {
      const spec = inp.specialty[specialtyKey] ?? [];
      if (!spec.length) warnings.push(`no episodes supplied for the weekday specialty "${specialtyKey}": the evening gap is filled with old-time radio`);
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
    const prev = entries[entries.length - 1];
    if (!prev || prev.kind !== 'station-id') add({ startMs: t, endMs: t + idSec * 1000, kind: 'station-id', label: 'Station ID' }); // every Rush slot opens with an ID
    clipEntry(clip, 'rush-on-this-day', `Rush Limbaugh, On This Day: ${clip.name}`);
    addBreak(breaks.pick('rush-after', t));
    return false;
  };

  // --- gap fill: old-time radio chosen by length, then short clip sequences -------------------------------------------
  const lateOkSec = SLIDE_LATE_SEC - ESTIMATE_MARGIN_SEC;
  const familyOrder = (): OtrFamilyKey[] => (phase === 'overnight' ? ['cbs', 'suspense', 'dimx', 'backup'] : ['suspense', 'dimx', 'cbs', 'backup']);
  const pickOtr = (gapSec: number, earlySec: number): OtrClip | null => {
    const free = inp.otr.filter((c) => !usedOtr.has(c.id) && c.durationSec > 0);
    if (!free.length) return null;
    const main = free.filter((c) => c.family !== 'backup');
    const pool = main.length ? main : free;
    const minUnit = Math.min(...pool.map((c) => c.durationSec)) + trailerEstSec;
    const remOf = (c: OtrClip): number => gapSec - (c.durationSec + trailerEstSec);
    const isFinal = (c: OtrClip): boolean => { const r = remOf(c); return r <= earlySec && r >= -lateOkSec; };
    for (const fam of familyOrder()) {
      const finals = pool.filter((c) => c.family === fam && isFinal(c));
      if (finals.length) return finals.reduce((m, c) => (Math.abs(remOf(c)) < Math.abs(remOf(m)) ? c : m));
    }
    for (const fam of familyOrder()) {
      const c = pool.find((x) => x.family === fam && remOf(x) >= minUnit);
      if (c) return c;
    }
    return null;
  };
  // --- concerts: a whole concert is one unit chosen by length like old-time radio; evening and overnight gaps only; never two in a row -----------
  const usedConcert = new Set<string>();
  let lastFillWasConcert = false;
  const pickConcert = (gapSec: number, earlySec: number): Clip | null => {
    if (!CONCERT_PHASES.includes(phase) || lastFillWasConcert) return null;
    const free = (inp.concerts ?? []).filter((c) => !usedConcert.has(c.id) && c.durationSec > 0);
    if (!free.length) return null;
    const remOf = (c: Clip): number => gapSec - c.durationSec;
    const finals = free.filter((c) => { const r = remOf(c); return r <= earlySec && r >= -lateOkSec; });
    if (finals.length) return finals.reduce((m, c) => (Math.abs(remOf(c)) < Math.abs(remOf(m)) ? c : m));
    // Not a final fit: only if the rest of the gap can still be filled with a real old-time radio unit (a concert never leaves a hole nothing can fill).
    const otrMin = inp.otr.filter((o) => !usedOtr.has(o.id) && o.durationSec > 0).reduce((m, o) => Math.min(m, o.durationSec), Infinity) + trailerEstSec;
    return free.find((c) => Number.isFinite(otrMin) && remOf(c) - earlySec >= otrMin) ?? null;
  };
  /** Fill from t until the pin's early edge: old-time radio when one fits, otherwise a short Paul Harvey / news / ID sequence. */
  const fillGap = (pinMs: number, why: string, earlySec: number): void => {
    for (let guard = 0; guard < 200; guard++) {
      const gapSec = (pinMs - t) / 1000;
      if (t >= pinMs - earlySec * 1000) return;
      if (gapSec - earlySec < 30) { t = pinMs - earlySec * 1000; return; } // a hole under 30 s is not worth another clip
      const cn = pickConcert(gapSec, earlySec);
      if (cn) {
        usedConcert.add(cn.id); lastFillWasConcert = true;
        clipEntry(cn, 'concert', `Concert: ${cn.name}`);
        continue;
      }
      const c = pickOtr(gapSec, earlySec);
      if (c) {
        lastFillWasConcert = false;
        usedOtr.add(c.id);
        clipEntry(c, 'otr', `Old-time radio: ${c.name}`, c.family);
        add({ startMs: t, endMs: t + idSec * 1000, kind: 'station-id', label: 'Station ID' });
        const ph = nextPh(); if (ph) clipEntry(ph, 'paul-harvey', `Paul Harvey: ${ph.name}`); else warnOnce('ph', `${phase}: the Paul Harvey clips for today are used up, later breaks are a station ID only`);
        const nw = nextNews(); if (nw) clipEntry(nw, 'news', `News: ${nw.name}`); else warnOnce('news', `${phase}: the news clips for today are used up`);
        continue;
      }
      // Nothing fits as old-time radio: a short sequence (Paul Harvey, news, station ID) that lands on the window.
      // A clip too long for the hole is skipped (and kept for later), never thrown away. If no clip fits, nothing is planned there: a station ID is
      // only added after a clip, so the same ID can never repeat back to back to fill time (that was the 1-3 minute repeating ID).
      lastFillWasConcert = false;
      const room = (): number => (pinMs - t) / 1000 + 60; // a unit may run at most 60 s past the pin
      let added = false;
      const fp = takeFit(phList, phIdx, room());
      if (fp) { if (fp.at !== phIdx) { [phList[phIdx], phList[fp.at]] = [phList[fp.at], phList[phIdx]]; } phIdx++; clipEntry(fp.clip, 'paul-harvey', `Paul Harvey: ${fp.clip.name}`); added = true; }
      const fn = takeFit(newsList, newsIdx, room());
      if (fn) { if (fn.at !== newsIdx) { [newsList[newsIdx], newsList[fn.at]] = [newsList[fn.at], newsList[newsIdx]]; } newsIdx++; clipEntry(fn.clip, 'news', `News: ${fn.clip.name}`); added = true; }
      if (!added) {
        const to = pinMs - earlySec * 1000;
        warnings.push(`GAP ${hhmm(t)}-${hhmm(to)} (${why}): no old-time radio, Paul Harvey or news clip short enough is left to fill it, nothing is planned there`);
        t = to; return;
      }
      add({ startMs: t, endMs: t + idSec * 1000, kind: 'station-id', label: 'Station ID' });
    }
  };

  for (let guard = 0; guard < 5000; guard++) {
    const pin = pins[pinIdx];
    if (!pin) break;
    // The day's end pin never fires early: the next day's first show starts on the 05:00 clock, so the last unit must reach it (a short overshoot is cut by appendNextDay).
    const earlySec = pin.kind === 'end' ? 0 : SLIDE_EARLY_SEC;
    if (t >= pin.ms - earlySec * 1000) { const stop = firePin(pin); pinIdx++; if (stop) break; continue; }
    if (phase === 'overnight') { fillGap(pin.ms, 'overnight', earlySec); continue; }
    while (queue.length && queue[0].cursorSec >= queue[0].show.episode.durationSec) queue.shift();
    const item = queue[0];
    if (!item) { fillGap(pin.ms, phase === 'morning' ? 'no fresh podcast left' : 'evening shows used up', earlySec); continue; }
    if (!(item.show.episode.durationSec > 0)) { warnings.push(`${item.show.name}: episode has no usable length, skipped`); queue.shift(); continue; }
    const cut = chooseCut(estimateShow(item.show, item.cursorSec, t, estimates), pin.ms, item.cursorSec, item.show.episode.durationSec);
    if (cut.kind === 'full') { runShow(item, {}); queue.shift(); }
    else if (cut.kind === 'boundary') runShow(item, { stopAfterBreaks: cut.stopAfterBreaks });
    else {
      warnings.push(`cut-in: ${item.show.name} cut mid-talk near ${hhmm(pin.ms)} for ${pin.label}; ${pin.kind === 'rush' ? 'it resumes afterwards' : 'the rest of it is not played today'}`);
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

export function formatDayPlan(plan: DayPlan): string {
  const lines: string[] = [];
  let lastPhase = '';
  for (const e of plan.entries) {
    if (e.phase !== lastPhase) { lines.push('', `=== ${e.phase.toUpperCase()} ===`); lastPhase = e.phase; }
    const len = mmss((e.endMs - e.startMs) / 1000);
    const extra = e.kind === 'talk' ? ` [${mmss(e.fromSec as number)}-${mmss(e.toSec as number)}]` : '';
    lines.push(`${hhmm(e.startMs)}  ${e.kind.padEnd(10)} ${len.padStart(6)}  ${e.label}${extra}`);
  }
  return lines.join('\n');
}

export interface DaySummary {
  totalMin: number; talkMin: number; otrMin: number; clipMin: number; concertMin: number; concertCount: number; idCount: number; paulHarveyCount: number; newsCount: number; otrCount: number;
  firstStart: string; lastEnd: string;
}
export function summarizeDay(plan: DayPlan): DaySummary {
  const dur = (f: (e: DayEntry) => boolean) => Math.round(plan.entries.filter(f).reduce((a, e) => a + (e.endMs - e.startMs), 0) / 60000);
  const cnt = (f: (e: DayEntry) => boolean) => plan.entries.filter(f).length;
  const first = plan.entries[0]; const last = plan.entries[plan.entries.length - 1];
  return {
    totalMin: Math.round(((last?.endMs ?? plan.startMs) - plan.startMs) / 60000),
    talkMin: dur((e) => e.kind === 'talk'), otrMin: dur((e) => e.role === 'otr'), clipMin: dur((e) => e.kind === 'clip' && e.role !== 'otr' && e.role !== 'concert'), concertMin: dur((e) => e.role === 'concert'), concertCount: cnt((e) => e.role === 'concert'),
    idCount: cnt((e) => e.kind === 'station-id'), paulHarveyCount: cnt((e) => e.role === 'paul-harvey'), newsCount: cnt((e) => e.role === 'news'), otrCount: cnt((e) => e.role === 'otr'),
    firstStart: first ? hhmm(first.startMs) : '-', lastEnd: last ? hhmm(last.endMs) : '-',
  };
}
export { denverParts };
