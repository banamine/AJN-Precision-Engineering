/* A show's own guide channel: the episodes from the last 7 days, newest first, repeating. Nothing in 7 days: the newest one repeats
 * until a fresh one arrives. Each guide day starts at midnight America/Denver. An episode published during the day is picked at the next
 * slot boundary (it never cuts the one on air). Pure: same episodes in -> same schedule on every server instance.
 * The 24/7 "Fresh first" network channel does NOT use this; it keeps server/podcastStack.ts. */
import type { Program, ScheduleChannel } from '../src/types';
import { layoutFreshFirstStack } from './podcastStack';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const SHOW_WINDOW_DAYS = 7;
/** Trailers and promos are left out of the loop when the show has anything longer (they stay in the episode list). */
const PROMO_MS = 5 * 60_000;
const MIN_SLOT_MS = 60_000;

const DENVER = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const offsetAt = (ms: number): number => {
  const p = Object.fromEntries(DENVER.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
};
/** Epoch ms of 00:00 America/Denver on the Denver date containing `ms`. DST days are 23 or 25 hours long. */
export function denverMidnight(ms: number): number {
  const wall = ms + offsetAt(ms);
  const day = Math.floor(wall / DAY) * DAY;
  return day - offsetAt(day - offsetAt(ms));
}
const nextDenverMidnight = (dayStart: number): number => denverMidnight(dayStart + 36 * HOUR);

const slot = (p: Program, start: number, end: number, dayStart: number, tier: string): Program => ({
  ...p,
  id: `${p.id}:s${start}`,
  startTimeUtc: new Date(start).toISOString(), endTimeUtc: new Date(end).toISOString(),
  startTime: (start - dayStart) / HOUR, endTime: (end - dayStart) / HOUR, startHour: (start - dayStart) / HOUR, endHour: (end - dayStart) / HOUR,
  metadata: { ...(p.metadata ?? {}), epg: 'utc', scheduledVod: true, airedUtc: (p.metadata as any)?.airedUtc ?? ((p.metadata as any)?.backCatalog ? undefined : p.startTimeUtc), stackTier: tier },
} as Program);

/** Slots for yesterday, today and tomorrow (Denver days), so every US viewer's local midnight-to-midnight is covered. */
export function layoutShowLoop(programs: Program[], now: Date, opts: { defaultMinutes?: number } = {}): Program[] {
  if (!programs.length) return [];
  const cands = programs.map((p) => {
    const md = (p.metadata ?? {}) as Record<string, unknown>;
    const dur = Number(md.durationSeconds);
    const pub = md.backCatalog ? NaN : Date.parse(String(md.airedUtc ?? p.startTimeUtc ?? ''));
    return { p, pub: Number.isFinite(pub) ? pub : null, ms: Math.max(MIN_SLOT_MS, dur > 0 ? dur * 1000 : (opts.defaultMinutes ?? 45) * 60_000) };
  });
  const dated = cands.filter((c) => c.pub !== null).sort((a, b) => (b.pub as number) - (a.pub as number));
  const today = denverMidnight(now.getTime());
  const days = [denverMidnight(today - 12 * HOUR), today, nextDenverMidnight(today)];
  const out: Program[] = [];
  for (const dayStart of days) {
    const dayEnd = nextDenverMidnight(dayStart);
    const since = dayStart - SHOW_WINDOW_DAYS * DAY;
    const aired = new Set<(typeof cands)[number]>();
    let last: (typeof cands)[number] | undefined;
    for (let t = dayStart; t < dayEnd;) {
      const published = dated.filter((c) => (c.pub as number) <= t);
      let set = published.filter((c) => (c.pub as number) >= since);
      const long = set.filter((c) => c.ms >= PROMO_MS);
      if (long.length) set = long;
      const replay = !set.length;
      if (replay) set = [published.find((c) => c.ms >= PROMO_MS) ?? published[0] ?? dated[dated.length - 1] ?? cands[0]];
      // Published since the day began and not aired yet: it goes next. Otherwise the next older one, wrapping to the newest.
      const fresh = set.find((c) => c.pub !== null && c.pub > dayStart && !aired.has(c));
      const i = last ? set.indexOf(last) : -1;
      const pick = fresh ?? set[(i + 1) % set.length];
      aired.add(pick); last = pick;
      const end = Math.min(t + pick.ms, dayEnd);
      out.push(slot(pick.p, t, end, dayStart, replay ? 'replay-newest' : 'last-7-days'));
      t = end;
    }
  }
  return out;
}

/** The 24/7 network channel: same picks as before (podcastStack is untouched), for three UTC days with real timestamps for the grid. */
export function layoutNetworkWindow(programs: Program[], now: Date, opts: { defaultMinutes?: number } = {}): Program[] {
  return [-1, 0, 1].flatMap((d) => layoutFreshFirstStack(programs, new Date(now.getTime() + d * DAY), opts))
    .map((p) => ({ ...p, metadata: { ...(p.metadata ?? {}), epg: 'utc', scheduledVod: true } } as Program));
}

/* The same episode repeats through the day, so each copy is kept small (the light guide has an 8 MiB limit): a short description and
 * no feed bookkeeping the browser never reads. */
const slim = (p: Program, unscheduled: boolean): Program => {
  const { externalId, guid, sourceFeed, ...metadata } = (p.metadata ?? {}) as Record<string, unknown>;
  const out = { ...p, description: p.description && p.description.length > 120 ? `${p.description.slice(0, 117)}...` : p.description, metadata } as Program & Record<string, unknown>;
  if (unscheduled) { delete out.startTime; delete out.endTime; delete out.startTimeUtc; delete out.endTimeUtc; }
  return out;
};

/** Send only what this viewer's grid can show. `tz` is Date#getTimezoneOffset(); without it, the Denver day plus 3 hours each side. */
export function trimPodcastWindow(channels: ScheduleChannel[], now: Date, tz?: unknown): ScheduleChannel[] {
  const off = typeof tz === 'string' && tz.trim() !== '' && Math.abs(Number(tz)) <= 14 * 60 ? Number(tz) * 60_000 : null;
  let from: number, to: number;
  if (off === null) { const s = denverMidnight(now.getTime()); from = s - 3 * HOUR; to = nextDenverMidnight(s) + 3 * HOUR; }
  else { const s = Math.floor((now.getTime() - off) / DAY) * DAY + off; from = s - HOUR; to = s + DAY + HOUR; }
  return channels.map((c) => c.id.startsWith('pod-')
    ? { ...c, programs: c.programs.filter((p) => Date.parse(p.endTimeUtc ?? '') > from && Date.parse(p.startTimeUtc ?? '') < to).map((p) => slim(p, false)),
        ...(c.episodes ? { episodes: c.episodes.map((p) => slim(p, true)) } : {}) }
    : c);
}
