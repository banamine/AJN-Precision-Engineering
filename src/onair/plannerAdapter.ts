// AJN On Air Phase 5: turns the 24-hour day planner's schedule into the run of show the playout engine plays.
// Pure TypeScript: no React, no audio, no network, no wall clock. Everything comes in through PlannerCtx.
// No music in the daytime. Real data only: talk is today's fresh edition plus the real filler pool (Paul Harvey, news, old-time radio); station IDs are the files in public/audio/station-ids. When something needed is missing
// the build says so in `reason` and the page keeps the classic run of show: nothing is invented to fill a gap.
import type { Edition, EditionSlot } from '../utils/dailyEdition';
import type { FillClip, FillerPool, OtrFamily } from '../../server/onairFiller';
import { planDay, summarizeDay, type Clip, type OtrClip, type DayInputs, type DayPlan, type DayEntry, type DaySummary, type TalkShow } from './dayPlanner';
import { rotatedPool } from './rotation';
import { tidyShowName, type Segment } from './runOfShow';
import { denverParts, denverMs } from './denverClock';
import type { SpecialtyKey } from './weekdayRotation';
import { fillerArtFor } from './fillerArt';
import { mixedLengthsMs } from './trackMix';
import type { LibTrack } from './libraryTracks';
import type { ConcertFill } from '../../server/onairFiller';

/** A station ID is a 6-second bumper: never longer, never more than one a minute. */
export const STATION_ID_MAX_SEC = 6;
/** Station IDs are switched off: they repeated on air. Nothing plays as a station ID until this is turned back on on purpose. */
export const STATION_IDS_ENABLED = false;
export const STATION_ID_MIN_GAP_MS = 60_000;
/** A concert block's length window in the engine is [musicSec-60, musicSec+60]. Planned length + this puts the window's floor 5 s under the real end, so the engine can only
 *  leave the block after the LAST track (never at an earlier track boundary), i.e. a concert is played whole. */
export const CONCERT_EXIT_PAD_SEC = 55;
/** The planned length of a concert: its tracks as the player will actually play them (each song except the last starts under the tail of the one before). */
export const concertPlannedMs = (c: Pick<ConcertFill, 'tracks'>): number => mixedLengthsMs(c.tracks.map((t) => t.durMs)).reduce((a, b) => a + b, 0);

export interface StationIdItem { id: string; file: string; kind: string; dayparts: string[]; seconds: number }
export interface StationIdManifest { basePath: string; items: StationIdItem[] }

export interface PlannerCtx {
  edition: Edition | null;
  pool: FillerPool | null;
  stationIds: StationIdManifest;
  /** Denver date of the broadcast day to plan; default = the edition's date. */
  dateKey?: string;
  seed?: number;
}

export interface PlannerBuild {
  ok: boolean;
  /** Plain words when ok is false (why the classic run of show is used instead). */
  reason: string;
  plan: DayPlan | null;
  segments: Segment[];
  summary: DaySummary | null;
  notes: string[];
}

/** Clips set aside per day in each rotating pool: the next day starts this many places further on, so nothing comes round again until the pool is used up. */
export const PER_DAY = { harvey: 30, news: 12, otr: 14, concert: 4 } as const;
const SPECIALTY_CLIPS = 4;
const WAR_ROOM_TAG = "REAL AMERICA'S VOICE";
const hash32 = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const kindOf = (name: string): 'standard' | 'alex-jones' => (/alex jones|infowars/i.test(name) ? 'alex-jones' : 'standard');

interface Src { src: string; programId: string; guid: string; channelId?: string; showId?: string; artUrl?: string; baseSec: number; name: string; title: string; networkTag: string; tag: string; filler: boolean; clipDate: string | null; why: string; durSec: number }

export function dayKeyAt(ms: number): string {
  const p = denverParts(ms);
  if (p.hour >= 5) return p.dateKey;
  const y = denverParts(ms - 6 * 3600_000);
  return y.dateKey;
}

const clipSrc = (c: FillClip, tag: string, why: string): Src => ({ src: c.src, programId: `fill-${c.showId}-${hash32(c.src + c.startSec)}`, guid: `${c.src}#${c.startSec}`, channelId: c.channelId, showId: c.showId, artUrl: fillerArtFor(c.channel), baseSec: c.startSec, name: c.channel, title: c.title, networkTag: '', tag, filler: true, clipDate: c.clipDate, why, durSec: c.durSec });
const slotSrc = (s: EditionSlot): Src => ({ src: s.src, programId: s.programId, guid: s.guid, channelId: s.channelId, showId: s.showId, artUrl: s.artUrl, baseSec: 0, name: tidyShowName(s.showName), title: s.title, networkTag: s.showId === 'bannon-war-room' ? WAR_ROOM_TAG : '', tag: s.label ? s.label.toUpperCase() : 'TODAY', filler: false, clipDate: null, why: 'fresh podcast', durSec: s.durationSeconds });

/** Pick the five Rush slots: one hour per year (the first hour of that year's show), only years that have today's exact month/day when any do,
 *  spread by rank over the eligible years (index round(i*(n-1)/4)), oldest to newest. Fewer than five years: all of them, the other slots stay empty. */
export function pickRush(rush: readonly FillClip[], dateKey?: string): { slots: (FillClip | null)[]; years: number[]; exact: boolean } {
  const md = dateKey ? dateKey.slice(5) : '';
  const dated = rush.filter((c) => c.clipDate);
  const exactList = md ? dated.filter((c) => (c.clipDate as string).slice(5) === md) : [];
  const exact = exactList.length > 0;
  const list = exact ? exactList : dated;
  const byYear = new Map<number, FillClip>();
  for (const c of [...list].sort((a, b) => (a.clipDate ?? '').localeCompare(b.clipDate ?? '') || a.title.localeCompare(b.title) || a.src.localeCompare(b.src))) {
    const y = Number((c.clipDate as string).slice(0, 4));
    if (!byYear.has(y)) byYear.set(y, c);
  }
  const years = [...byYear.keys()].sort((a, b) => a - b);
  const n = years.length;
  const slots: (FillClip | null)[] = [null, null, null, null, null];
  if (n === 0) return { slots, years, exact };
  const idx = n >= 5 ? [0, 1, 2, 3, 4].map((i) => Math.round((i * (n - 1)) / 4)) : years.map((_, i) => i);
  idx.forEach((k, i) => { slots[i] = byYear.get(years[k]) ?? null; });
  return { slots, years: idx.map((k) => years[k]), exact };
}

export function buildPlannerDay(ctx: PlannerCtx): PlannerBuild {
  const fail = (reason: string): PlannerBuild => ({ ok: false, reason, plan: null, segments: [], summary: null, notes: [] });
  const { edition, pool } = ctx;
  if (!edition || !edition.loop.length) return fail("today's fresh podcast edition is not available");
  if (!pool) return fail('the filler pool (news, Paul Harvey, Rush) is not available');
  if (!ctx.stationIds.items.length) return fail('no station ID files listed');

  const sources = new Map<string, Src>();
  const clipById = new Map<string, Clip>();
  const notes: string[] = [];
  const addShow = (id: string, name: string, kind: 'standard' | 'alex-jones', src: Src): TalkShow => { sources.set(id, src); return { id, name, kind, episode: { id: `${id}:ep`, title: src.title, durationSec: src.durSec } }; };

  const morningLoop = edition.loop.filter((s) => s.durationSeconds > 0).map((s) => addShow(`slot:${s.programId}`, tidyShowName(s.showName), kindOf(s.showName), slotSrc(s)));
  const fresh = (pool.ajfresh ?? []).filter((c) => c.durSec > 0).slice(0, 3);
  const eveningShows = fresh.map((c, i) => addShow(`aj-fresh:${i}`, 'The Alex Jones Show', 'alex-jones', clipSrc(c, 'LATEST', 'current Alex Jones show')));
  if (!eveningShows.length) notes.push('no current Alex Jones shows in the pool: the evening is filled with archive shows and old-time radio');

  const talkBy = (match: RegExp): TalkShow[] => (pool.talk ?? []).filter((c) => match.test(c.channel) && c.durSec > 0).slice(0, SPECIALTY_CLIPS).map((c, i) => addShow(`talk:${c.channel}:${i}`, c.channel, 'standard', clipSrc(c, 'ARCHIVE TALK', 'archive talk hour')));
  const specialty: Partial<Record<SpecialtyKey, TalkShow[]>> = {
    'coast-to-coast': talkBy(/coast to coast/i),
    'long-john-nebel': talkBy(/nebel/i),
    'nwo-1969': talkBy(/new world order/i),
    'the-quash': pool.quash.filter((c) => c.durSec > 0).slice(0, SPECIALTY_CLIPS).map((c, i) => addShow(`quash:${i}`, 'The Quash', 'standard', clipSrc(c, 'BREAK', 'The Quash'))),
    'alex-jones-archive': pool.long.filter((c) => c.durSec > 0).slice(0, SPECIALTY_CLIPS).map((c, i) => addShow(`long:${i}`, c.channel, 'standard', clipSrc(c, 'FILLER', 'archive show'))),
  };

  const mkClips = (prefix: string, list: readonly FillClip[], tag: string, why: string): Clip[] =>
    list.filter((c) => c.durSec > 0).map((c, i) => { const id = `${prefix}:${i}`; sources.set(id, clipSrc(c, tag, why)); const clip = { id, name: c.title || c.channel, durationSec: c.durSec }; clipById.set(id, clip); return clip; });
  const rushPick = pickRush(pool.rush ?? [], ctx.dateKey ?? edition.dateKey);
  const rushPicked = rushPick.slots;
  if (!rushPick.exact && (pool.rush ?? []).length) notes.push("Rush: no show for today's exact month/day in the pool, using the nearest dates");
  if (rushPick.years.length && rushPick.years.length < 5) notes.push(`Rush: only ${rushPick.years.length} years available (${rushPick.years.join(', ')}), the other slots are skipped`);
  const rushSlots = rushPicked.map((c, i) => { if (!c) return null; const id = `rush:${i}`; sources.set(id, clipSrc(c, 'ARCHIVE', 'Rush Limbaugh, On This Day')); return { id, name: c.title || c.channel, durationSec: c.durSec } as Clip; });
  const dateKey = ctx.dateKey ?? edition.dateKey;
  const paulHarvey = mkClips('harvey', rotatedPool(pool.harvey ?? [], 'harvey', dateKey, PER_DAY.harvey), 'ARCHIVE', 'Paul Harvey short');
  const news = mkClips('news', rotatedPool(pool.news ?? [], 'news', dateKey, PER_DAY.news), 'FILLER', 'news clip');
  const otrFam = new Map<string, OtrFamily>();
  const otr: OtrClip[] = [];
  for (const fam of ['suspense', 'cbs', 'dimx', 'backup'] as OtrFamily[]) {
    const list = (pool.otr ?? []).filter((c) => (c.family ?? 'backup') === fam);
    for (const c of rotatedPool(list, `otr-${fam}`, dateKey, PER_DAY.otr)) {
      const id = `otr:${otr.length}`; sources.set(id, clipSrc(c, 'OLD-TIME RADIO', `old-time radio: ${c.channel}`)); otrFam.set(id, fam);
      otr.push({ id, name: c.title ? `${c.channel}: ${c.title}` : c.channel, durationSec: c.durSec, family: fam });
    }
  }
  if (!otr.length) notes.push('no old-time radio episodes in the pool: gaps are filled with Paul Harvey and news clips only');

  // Concerts: whole, in today's rotated order (same date-seeded no-repeat rotation as the old-time radio pools). Each one is a single unit with all its tracks.
  const concertById = new Map<string, ConcertFill>();
  const concerts: Clip[] = [];
  for (const cf of rotatedPool((pool.concerts ?? []).filter((c) => c.tracks.length > 0 && c.tracks.every((t) => t.durMs > 0)), 'concert', dateKey, PER_DAY.concert)) {
    const id = `concert:${concerts.length}`; concertById.set(id, cf);
    concerts.push({ id, name: cf.date ? `${cf.title} (${cf.date})` : cf.title, durationSec: Math.round(concertPlannedMs(cf) / 1000) });
  }
  if (!concerts.length) notes.push('no concerts in the pool: evening and overnight gaps use old-time radio only');
  // Every break uses the shortest station ID in the manifest (the 5.85 s one), never the long daypart cuts: an ID is a 6-second bumper.
  const allIds = ctx.stationIds.items.filter((x) => x.kind === 'station-id');
  const shortest = allIds.length ? Math.min(...allIds.map((x) => x.seconds)) : 0;
  const lastIdEndRef = { ms: -Infinity };
  // HARD RULE: a station ID never plays longer than 6 s. Only manifest IDs of 6 s or less are eligible; if there are none, station IDs are left out (never a long one).
  const idItems = !STATION_IDS_ENABLED ? [] : allIds.filter((x) => x.seconds === shortest && x.seconds <= STATION_ID_MAX_SEC);
  const inputs: DayInputs = { dateKey, morningLoop, eveningShows, specialty, rushSlots, paulHarvey, news, otr, concerts, stationIdSec: idItems.length ? Math.max(1, Math.round(shortest)) : 0 };
  let plan: DayPlan;
  try { plan = planDay(inputs); } catch (e) { return fail(`the day planner failed: ${e instanceof Error ? e.message : String(e)}`); }

  const idFor = (e: DayEntry, n: number): StationIdItem => {
    const hour = denverParts(e.startMs).hour;
    const dp = hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 23 ? 'daytime' : 'late-night';
    const fit = idItems.filter((x) => x.dayparts.includes(dp) || x.dayparts.includes('any'));
    const list = fit.length ? fit : idItems;
    return list[(hash32(dateKey) + n) % list.length];
  };

  const segs: Segment[] = [];
  let cursor = plan.entries[0]?.startMs ?? plan.startMs;
  let idN = 0;
  const push = (s: Omit<Segment, 'index' | 'startMs' | 'endMs' | 'plannedStartMs' | 'plannedEndMs' | 'origPlannedStartMs' | 'origPlannedEndMs' | 'actualStartMs' | 'actualEndMs' | 'driftMs'>): void => {
    segs.push({ ...s, index: segs.length + 1, startMs: cursor, endMs: cursor + s.durationMs, plannedStartMs: cursor, plannedEndMs: cursor + s.durationMs, origPlannedStartMs: cursor, origPlannedEndMs: cursor + s.durationMs, actualStartMs: null, actualEndMs: null, driftMs: 0 });
    cursor += s.durationMs;
  };
  const dateLabel = (ms: number): string => denverParts(ms).dateKey;
  const spoken = (e: DayEntry, src: Src, fromSec: number, toSec: number, kind: string): void => {
    const durMs = Math.round((toSec - fromSec) * 1000);
    if (!(durMs > 0)) return;
    const seq = segs.length + 1;
    const whole = fromSec <= 0 && toSec >= src.durSec - 1;
    push({
      id: `seg-pln-${dateKey}-${seq}`, type: 'podcast', name: src.name, showName: src.name, episodeTitle: src.title, networkTag: src.networkTag, publishedDate: src.clipDate ?? dateLabel(e.startMs),
      editionTag: src.tag, musicStation: null, musicSource: null, durationMs: durMs, src: src.src, programId: src.programId, guid: src.guid, channelId: src.channelId, showId: src.showId,
      ...(src.artUrl ? { artUrl: src.artUrl } : {}), filler: src.filler, why: src.why, clipDate: src.clipDate, plannerKind: kind,
      ...(src.baseSec + fromSec > 0 ? { startOffsetSec: src.baseSec + fromSec } : {}), ...(whole && src.baseSec === 0 ? {} : { endOffsetSec: src.baseSec + toSec }),
    });
  };

  for (const e of plan.entries) {
    if (e.kind === 'talk') {
      const src = sources.get(e.showId ?? ''); if (!src) { notes.push(`talk entry without a source: ${e.label}`); continue; }
      spoken(e, src, e.fromSec ?? 0, e.toSec ?? src.durSec, 'talk');
    } else if (e.kind === 'clip' && e.role === 'concert') {
      const cf = concertById.get(e.showId ?? ''); if (!cf) { notes.push(`concert entry without a source: ${e.label}`); continue; }
      const tracks: LibTrack[] = cf.tracks.map((t) => ({ src: t.src, title: t.title, artist: cf.title, album: cf.title, durationMs: t.durMs, estimated: false }));
      const durMs = concertPlannedMs(cf); const seq = segs.length + 1;
      push({
        id: `seg-pln-${dateKey}-${seq}`, type: 'music', name: cf.title, showName: 'Live Concert', episodeTitle: cf.title, networkTag: '', publishedDate: cf.date || dateLabel(e.startMs), editionTag: 'CONCERT',
        musicStation: null, musicSource: 'Library', plannedSource: 'Library', plannedTracks: tracks, durationMs: durMs, musicSec: Math.round(durMs / 1000) + CONCERT_EXIT_PAD_SEC,
        ...(cf.artUrl ? { artUrl: cf.artUrl } : {}), filler: true, why: 'live concert, played whole', plannerKind: 'concert',
      });
    } else if (e.kind === 'clip') {
      const src = sources.get(e.showId ?? ''); if (!src) { notes.push(`clip entry without a source: ${e.label}`); continue; }
      spoken(e, { ...src, tag: e.role === 'rush-on-this-day' ? 'ARCHIVE' : src.tag }, 0, src.durSec, e.role ?? 'clip');
    } else if (e.kind === 'station-id') {
      if (!idItems.length) continue; // no ID of 6 s or less in the manifest: no station ID is played
      if (segs.length && segs[segs.length - 1].plannerKind === 'station-id') continue; // safety net: a station ID never follows a station ID
      if (cursor - lastIdEndRef.ms < STATION_ID_MIN_GAP_MS) continue; // at most one station ID per minute, however the plan is cut
      const it = idFor(e, idN++);
      const seq = segs.length + 1;
      push({
        id: `seg-pln-${dateKey}-${seq}`, type: 'podcast', name: 'AJN Station ID', showName: 'AJN On Air', episodeTitle: 'Station ID', networkTag: '', publishedDate: dateLabel(e.startMs), editionTag: 'STATION ID',
        musicStation: null, musicSource: null, durationMs: Math.round(Math.min(it.seconds, STATION_ID_MAX_SEC) * 1000), endOffsetSec: STATION_ID_MAX_SEC, src: `${ctx.stationIds.basePath}${it.file}`, programId: `stationid-${it.id}-${seq}`, guid: `${ctx.stationIds.basePath}${it.file}`, showId: 'ajn-station-id',
        filler: true, why: 'station ID', plannerKind: 'station-id',
      });
      lastIdEndRef.ms = cursor;
    }
  }
  if (!segs.length) return fail('the day planner produced no playable segments');
  return { ok: true, reason: '', plan, segments: segs, summary: summarizeDay(plan), notes: [...notes, ...plan.warnings.map((w) => `plan: ${w}`)] };
}

/** Segments that start at or after `afterMs`, moved so the first one starts exactly at `afterMs`. Used when a newer plan is appended after the music block that is playing. */
export function segmentsFrom(segs: readonly Segment[], afterMs: number): Segment[] {
  const out = segs.filter((s) => s.startMs >= afterMs - 60_000);
  const shift = out.length ? Math.max(0, afterMs - out[0].startMs) : 0;
  return out.map((s, i) => ({ ...s, index: i + 1, startMs: s.startMs + shift, endMs: s.endMs + shift, plannedStartMs: s.startMs + shift, plannedEndMs: s.endMs + shift, origPlannedStartMs: s.startMs + shift, origPlannedEndMs: s.endMs + shift }));
}
/** Segments of a build that start at or after `afterMs` (used when a newer edition is appended after the current music block). */
export function segmentsAfter(build: PlannerBuild, afterMs: number): Segment[] { return segmentsFrom(build.segments, afterMs); }

// ---------------------------------------------------------------------------------------------------------------------
// Broadcast-day rules (05:00 to 05:00 Denver). The list that is playing must never wrap back to the first show of an old day,
// and a page load at any hour must plan the day that `now` is in.

/** The broadcast day a planner segment belongs to (from its id), or null for any other segment. */
export function dayKeyOfSegment(s: Segment): string | null { const m = /^seg-pln-(\d{4}-\d{2}-\d{2})-\d+$/.exec(s.id); return m ? m[1] : null; }
/** The broadcast day after `key`. */
export function nextDayKey(key: string): string { return dayKeyAt(denverMs(key, 29) + 1000); }

/** Same audio in the same order (start times are not compared: the engine slides them): used to leave the schedule alone when a newer edition changes nothing that is still to come. */
export function sameSchedule(a: readonly Segment[], b: readonly Segment[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]; const y = b[i];
    if (x.type !== y.type || x.guid !== y.guid || x.durationMs !== y.durationMs || x.startOffsetSec !== y.startOffsetSec || x.endOffsetSec !== y.endOffsetSec) return false;
    const tx = (x.plannedTracks ?? []).map((t) => t.src).join('|'); const ty = (y.plannedTracks ?? []).map((t) => t.src).join('|');
    if (tx !== ty) return false;
  }
  return true;
}

/**
 * Put the next broadcast day after the list that is playing. Everything that starts before the new day's first segment stays, plus the segment
 * on air (`keepThroughId`) even if it started late; the old day's overshoot past 05:00 is dropped so the new day starts on the clock.
 */
export function appendNextDay(ros: readonly Segment[], next: readonly Segment[], keepThroughId: string | null): Segment[] {
  if (!next.length) return [...ros];
  const boundary = next[0].startMs;
  const activeIdx = keepThroughId ? ros.findIndex((s) => s.id === keepThroughId) : -1;
  const keep = ros.filter((s, i) => s.startMs < boundary || i <= activeIdx);
  return [...keep, ...next].map((s, i) => ({ ...s, index: i + 1 }));
}

/** A stand-in that covers a gap when the next day's podcasts are not published yet or a plan was cut. Always real filler (an old-time radio episode or a Paul Harvey / news clip), never a replay of an old episode and never music. */
export interface StandIn { src: string; programId: string; guid: string; channelId?: string; showId?: string; name: string; title: string; durSec: number }
export function standInSegment(startMs: number, durMs: number, s: StandIn, n: number): Segment {
  const dur = Math.min(durMs, Math.round(s.durSec * 1000));
  return {
    id: `seg-bridge-${startMs}-${n}`, index: 0, type: 'podcast', name: s.name, showName: s.name, episodeTitle: s.title, networkTag: '', publishedDate: denverParts(startMs).dateKey, editionTag: 'FILLER',
    musicStation: null, musicSource: null, src: s.src, programId: s.programId, guid: s.guid, channelId: s.channelId, showId: s.showId, filler: true, why: 'stand-in for a gap', plannerKind: 'otr',
    durationMs: dur, endOffsetSec: Math.round(dur / 1000),
    startMs, endMs: startMs + dur, plannedStartMs: startMs, plannedEndMs: startMs + dur, origPlannedStartMs: startMs, origPlannedEndMs: startMs + dur, actualStartMs: null, actualEndMs: null, driftMs: 0,
  } as unknown as Segment;
}
/** Picks real stand-ins from the pool for a gap: the longest old-time radio episode that fits, then Paul Harvey clips. Returns [] when the pool has nothing. */
export function standInsForGap(pool: FillerPool | null, startMs: number, gapMs: number, used: Set<string>): Segment[] {
  if (!pool) return [];
  const out: Segment[] = []; let t = startMs; let left = gapMs; let n = 0;
  const asIn = (c: FillClip): StandIn => ({ src: c.src, programId: `fill-${c.showId}-${hash32(c.src + c.startSec)}`, guid: `${c.src}#${c.startSec}`, channelId: c.channelId, showId: c.showId, name: c.channel, title: c.title, durSec: c.durSec });
  const take = (list: readonly FillClip[]): FillClip | null => {
    const fit = list.filter((c) => !used.has(c.src) && c.durSec * 1000 <= left + 60_000).sort((a, b) => b.durSec - a.durSec);
    return fit[0] ?? null;
  };
  for (let g = 0; g < 40 && left > 60_000; g++) {
    const c = take((pool.otr ?? []).filter((x) => x.family !== 'backup')) ?? take(pool.otr ?? []) ?? take(pool.harvey ?? []);
    if (!c) break;
    used.add(c.src);
    const seg = standInSegment(t, left, asIn(c), n++); out.push(seg); t += seg.durationMs; left -= seg.durationMs;
  }
  return out;
}

export const ROLLOVER_LEAD_MS = 3 * 3600_000;
export const BRIDGE_LEAD_MS = 20 * 60_000;
export const BRIDGE_MS = 40 * 60_000;
export type RolloverAction = { kind: 'none' } | { kind: 'next-day'; segments: Segment[]; dayKey: string } | { kind: 'bridge'; segments: Segment[] };

/**
 * What the list that is playing needs so it never runs out and wraps back to an old day's first show.
 *  - Within 3 h of the end, with the next day's edition in hand: append that day's plan (it starts on the clock at 05:00).
 *  - Within 20 min of the end and no plan for the next day: a 40-minute live-station stand-in. It is replaced when the edition arrives.
 * `buildFor` plans one day from an edition (the page passes buildPlannerDay with its songs, pool and station IDs).
 */
export function rolloverAction(ros: readonly Segment[], nowMs: number, edition: Edition | null, buildFor: (ed: Edition, dayKey: string) => PlannerBuild, activeId: string | null, pool: FillerPool | null): RolloverAction {
  if (!ros.length) return { kind: 'none' };
  const last = ros[ros.length - 1];
  let lastKey: string | null = null;
  for (let i = ros.length - 1; i >= 0 && !lastKey; i--) lastKey = dayKeyOfSegment(ros[i]);
  if (!lastKey) return { kind: 'none' };
  const nextKey = nextDayKey(lastKey);
  if (ros.some((s) => dayKeyOfSegment(s) === nextKey)) return { kind: 'none' };
  const untilEnd = last.endMs - nowMs;
  if (untilEnd > ROLLOVER_LEAD_MS) return { kind: 'none' };
  if (edition && edition.dateKey === nextKey) {
    const b = buildFor(edition, nextKey);
    if (b.ok && b.segments.length) return { kind: 'next-day', segments: appendNextDay(ros, b.segments, activeId), dayKey: nextKey };
  }
  if (untilEnd <= BRIDGE_LEAD_MS) {
    const segs = standInsForGap(pool, last.endMs, BRIDGE_MS, new Set(ros.map((s) => s.guid ?? '').filter(Boolean).map((g) => g.split('#')[0])));
    if (segs.length) return { kind: 'bridge', segments: segs };
  }
  return { kind: 'none' };
}

/**
 * Join a newer plan onto what has already played, with the clock kept.
 *  - Audio that already played (or is playing) is never played again: a part of an episode that overlaps played audio is replaced by a stand-in of the same length
 *    (the unplayed rest of the episode still plays, ending when the plan said); a fully played one becomes a stand-in.
 *  - A gap between the cut and the new plan's first segment is covered by a stand-in, so every later segment stays on its planned Denver time.
 * Stand-ins are real filler (old-time radio or Paul Harvey, standInsForGap); a gap the pool cannot fill stays a gap, it is never music or an old episode.
 */
export function mergeNewPlan(played: readonly Segment[], fresh: readonly Segment[], afterMs: number, pool: FillerPool | null): Segment[] {
  const ledger = new Map<string, [number, number][]>();
  const note = (s: Segment): void => {
    if (s.type !== 'podcast' || !s.guid || s.plannerKind === 'station-id') return;
    const a = s.startOffsetSec ?? 0; const b = typeof s.endOffsetSec === 'number' ? s.endOffsetSec : a + s.durationMs / 1000;
    const l = ledger.get(s.guid) ?? []; l.push([a, b]); ledger.set(s.guid, l);
  };
  for (const s of played) note(s);
  const out: Segment[] = []; let cursor = afterMs;
  const usedSrc = new Set(played.map((s) => (s.guid ?? '').split('#')[0]).filter(Boolean));
  const standIn = (from: number, to: number): void => { if (to - from > 1000) out.push(...standInsForGap(pool, from, to - from, usedSrc)); };
  for (const f of fresh) {
    if (f.startMs > cursor) standIn(cursor, f.startMs);
    cursor = f.endMs;
    if (f.type === 'podcast' && f.guid && f.plannerKind !== 'station-id') {
      const a = f.startOffsetSec ?? 0; const b = typeof f.endOffsetSec === 'number' ? f.endOffsetSec : a + f.durationMs / 1000;
      let playedEnd = a;
      for (const [x, y] of ledger.get(f.guid) ?? []) if (x < b && y > a) playedEnd = Math.max(playedEnd, Math.min(y, b));
      const removedSec = playedEnd - a;
      if (removedSec > 0.5) {
        if (b - playedEnd < 30) { standIn(f.startMs, f.endMs); continue; }
        const cutMs = Math.round(removedSec * 1000);
        standIn(f.startMs, f.startMs + cutMs);
        const t: Segment = { ...f, startMs: f.startMs + cutMs, plannedStartMs: f.startMs + cutMs, origPlannedStartMs: f.startMs + cutMs, durationMs: f.durationMs - cutMs, startOffsetSec: playedEnd, endOffsetSec: b };
        note(t); out.push(t); continue;
      }
      note(f);
    }
    out.push(f);
  }
  return out.map((s, i) => ({ ...s, index: i + 1 }));
}
