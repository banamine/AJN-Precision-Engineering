// AJN On Air Phase 5: turns the 24-hour day planner's schedule into the run of show the playout engine plays.
// Pure TypeScript: no React, no audio, no network, no wall clock. Everything comes in through PlannerCtx.
// Real data only: songs are the app library's Pop & Hits songs with a verified length (popLibrary.ts); talk is today's fresh
// edition plus the real filler pool; station IDs are the files in public/audio/station-ids. When something needed is missing
// the build says so in `reason` and the page keeps the classic run of show: nothing is invented to fill a gap.
import type { Edition, EditionSlot } from '../utils/dailyEdition';
import type { FillClip, FillerPool } from '../../server/onairFiller';
import { planDay, summarizeDay, type Clip, type DayInputs, type DayPlan, type DayEntry, type DaySummary, type TalkShow } from './dayPlanner';
import type { MusicTrack } from './musicLibrary';
import type { LibTrack } from './libraryTracks';
import { tidyShowName, type Segment } from './runOfShow';
import { denverParts } from './denverClock';
import { splitArtistTitle } from './popLibrary';
import type { SpecialtyKey } from './weekdayRotation';

export interface StationIdItem { id: string; file: string; kind: string; dayparts: string[]; seconds: number }
export interface StationIdManifest { basePath: string; items: StationIdItem[] }

export interface PlannerCtx {
  edition: Edition | null;
  pool: FillerPool | null;
  /** Songs with a verified length and a real file path (Pop & Hits). */
  songs: readonly MusicTrack[];
  genres: ReadonlySet<string>;
  stationIds: StationIdManifest;
  backupStations: readonly string[];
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

const MIN_SONGS = 20;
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

const clipSrc = (c: FillClip, tag: string, why: string): Src => ({ src: c.src, programId: `fill-${c.showId}-${hash32(c.src + c.startSec)}`, guid: `${c.src}#${c.startSec}`, channelId: c.channelId, showId: c.showId, baseSec: c.startSec, name: c.channel, title: c.title, networkTag: '', tag, filler: true, clipDate: c.clipDate, why, durSec: c.durSec });
const slotSrc = (s: EditionSlot): Src => ({ src: s.src, programId: s.programId, guid: s.guid, channelId: s.channelId, showId: s.showId, artUrl: s.artUrl, baseSec: 0, name: tidyShowName(s.showName), title: s.title, networkTag: s.showId === 'bannon-war-room' ? WAR_ROOM_TAG : '', tag: s.label ? s.label.toUpperCase() : 'TODAY', filler: false, clipDate: null, why: 'fresh podcast', durSec: s.durationSeconds });

/** Pick five Rush hours, earliest year first, spread evenly (one per pinned slot). */
function pickRush(rush: readonly FillClip[]): (FillClip | null)[] {
  if (!rush.length) return [null, null, null, null, null];
  const sorted = [...rush].sort((a, b) => (a.clipDate ?? '').localeCompare(b.clipDate ?? '') || a.src.localeCompare(b.src));
  return [0, 1, 2, 3, 4].map((i) => sorted[Math.min(sorted.length - 1, Math.floor((i * sorted.length) / 5))] ?? null);
}

export function buildPlannerDay(ctx: PlannerCtx): PlannerBuild {
  const fail = (reason: string): PlannerBuild => ({ ok: false, reason, plan: null, segments: [], summary: null, notes: [] });
  const { edition, pool } = ctx;
  if (!edition || !edition.loop.length) return fail("today's fresh podcast edition is not available");
  if (!pool) return fail('the filler pool (news, Paul Harvey, Rush) is not available');
  if (ctx.songs.length < MIN_SONGS) return fail(`only ${ctx.songs.length} library songs with a verified length (need ${MIN_SONGS})`);
  if (!ctx.stationIds.items.length) return fail('no station ID files listed');

  const sources = new Map<string, Src>();
  const clipById = new Map<string, Clip>();
  const notes: string[] = [];
  const addShow = (id: string, name: string, kind: 'standard' | 'alex-jones', src: Src): TalkShow => { sources.set(id, src); return { id, name, kind, episode: { id: `${id}:ep`, title: src.title, durationSec: src.durSec } }; };

  const morningLoop = edition.loop.filter((s) => s.durationSeconds > 0).map((s) => addShow(`slot:${s.programId}`, tidyShowName(s.showName), kindOf(s.showName), slotSrc(s)));
  const fresh = (pool.ajfresh ?? []).filter((c) => c.durSec > 0).slice(0, 3);
  const eveningShows = fresh.map((c, i) => addShow(`aj-fresh:${i}`, 'The Alex Jones Show', 'alex-jones', clipSrc(c, 'LATEST', 'current Alex Jones show')));
  if (!eveningShows.length) notes.push('no current Alex Jones shows in the pool: the evening is filled with archive and music');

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
  const rushPicked = pickRush(pool.rush ?? []);
  const rushSlots = rushPicked.map((c, i) => { if (!c) return null; const id = `rush:${i}`; sources.set(id, clipSrc(c, 'ARCHIVE', 'Rush Limbaugh, On This Day')); return { id, name: c.title || c.channel, durationSec: c.durSec } as Clip; });
  const paulHarvey = mkClips('harvey', pool.harvey ?? [], 'ARCHIVE', 'Paul Harvey short');
  const news = mkClips('news', pool.news ?? [], 'FILLER', 'news clip');

  const dateKey = ctx.dateKey ?? edition.dateKey;
  const inputs: DayInputs = {
    dateKey, seed: ctx.seed, morningLoop, eveningShows, specialty, rushSlots, paulHarvey, news,
    music: { tracks: ctx.songs, genres: ctx.genres },
    backup: { stations: ctx.backupStations },
  };
  let plan: DayPlan;
  try { plan = planDay(inputs); } catch (e) { return fail(`the day planner failed: ${e instanceof Error ? e.message : String(e)}`); }

  const songById = new Map(ctx.songs.map((t) => [t.id, t]));
  const libTrack = (t: MusicTrack): LibTrack => { const at = splitArtistTitle(t.title, undefined); return { src: t.file, title: t.title || at.title, artist: t.artist || at.artist, album: '', durationMs: Math.round((t.durationSec as number) * 1000), estimated: false }; };
  const idFor = (e: DayEntry, n: number): StationIdItem => {
    const hour = denverParts(e.startMs).hour;
    const dp = hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 23 ? 'daytime' : 'late-night';
    const ids = ctx.stationIds.items.filter((x) => x.kind === 'station-id');
    const fit = ids.filter((x) => x.dayparts.includes(dp) || x.dayparts.includes('any'));
    const list = fit.length ? fit : ids;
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
    } else if (e.kind === 'clip') {
      const src = sources.get(e.showId ?? ''); if (!src) { notes.push(`clip entry without a source: ${e.label}`); continue; }
      spoken(e, { ...src, tag: e.role === 'rush-on-this-day' ? 'ARCHIVE' : src.tag }, 0, src.durSec, e.role ?? 'clip');
    } else if (e.kind === 'station-id') {
      const it = idFor(e, idN++);
      const seq = segs.length + 1;
      push({
        id: `seg-pln-${dateKey}-${seq}`, type: 'podcast', name: 'AJN Station ID', showName: 'AJN On Air', episodeTitle: 'Station ID', networkTag: '', publishedDate: dateLabel(e.startMs), editionTag: 'STATION ID',
        musicStation: null, musicSource: null, durationMs: Math.round(it.seconds * 1000), src: `${ctx.stationIds.basePath}${it.file}`, programId: `stationid-${it.id}-${seq}`, guid: `${ctx.stationIds.basePath}${it.file}`, showId: 'ajn-station-id',
        filler: true, why: 'station ID', plannerKind: 'station-id',
      });
    } else if (e.kind === 'music') {
      const seq = segs.length + 1;
      const backup = e.role === 'backup-live-109';
      const tracks = backup ? [] : (e.tracks ?? []).map((id) => songById.get(id)).filter((t): t is MusicTrack => !!t).map(libTrack);
      if (!backup && !tracks.length) { notes.push(`music entry with no usable songs at ${e.label}`); continue; }
      const durMs = backup ? Math.round(e.endMs - e.startMs) : tracks.reduce((a, t) => a + t.durationMs, 0);
      const station = e.station ?? ctx.backupStations[0] ?? 'Classic Rock 109';
      push({
        id: `seg-pln-${dateKey}-${seq}`, type: 'music', name: backup ? `Live 109 backup (${station})` : `Music (${e.tier ?? 'break'})`, showName: backup ? station : 'Library music', episodeTitle: null,
        networkTag: backup ? 'LIVE 109' : 'LIBRARY', publishedDate: dateLabel(e.startMs), editionTag: backup ? 'BACKUP' : 'MUSIC', musicStation: station, musicSource: backup ? 'Live 109' : 'Library',
        plannedSource: backup ? 'Live 109' : 'Library', durationMs: durMs, musicSec: Math.round(durMs / 1000), plannerKind: backup ? 'backup' : 'music', ...(backup ? {} : { plannedTracks: tracks }),
      });
    }
  }
  if (!segs.length) return fail('the day planner produced no playable segments');
  return { ok: true, reason: '', plan, segments: segs, summary: summarizeDay(plan), notes: [...notes, ...plan.warnings.map((w) => `plan: ${w}`)] };
}

/** Segments of a build that start at or after `afterMs` (used when a newer edition is appended after the current music block). */
export function segmentsAfter(build: PlannerBuild, afterMs: number): Segment[] {
  const out = build.segments.filter((s) => s.startMs >= afterMs - 60_000);
  const shift = out.length ? Math.max(0, afterMs - out[0].startMs) : 0;
  return out.map((s, i) => ({ ...s, index: i + 1, startMs: s.startMs + shift, endMs: s.endMs + shift, plannedStartMs: s.startMs + shift, plannedEndMs: s.endMs + shift, origPlannedStartMs: s.startMs + shift, origPlannedEndMs: s.endMs + shift }));
}
