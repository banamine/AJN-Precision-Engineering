/* MAIN GUIDE VIEW: pure model. No React, no DOM, no network, no randomness.
 * Turns real /api/schedule channels into honest guide rows:
 *   LIVE      a live stream with no fixed program times (shown as a banner, never with invented times)
 *   GUIDE     a channel with real timed programs
 *   AJN LOOP  an AJN virtual replay schedule (not the original air time)
 * Times use the same convention as the existing guide: grid hours of the viewer's local day (see guide/groupProgramsForGrid.localHours). */
import type { Program, ScheduleChannel } from '../types';
import { localHours } from '../guide/groupProgramsForGrid';
import { isLiveStream } from '../guide/liveTune';

export type RowKind = 'LIVE' | 'GUIDE' | 'AJN LOOP';
export const MINUTES_PER_DAY = 1440;
export const WINDOW_MIN = 240;
export const STEP_MIN = 60;

export interface ParsedName { clean: string; quality: string | null; geoBlocked: boolean; not247: boolean; initials: string }

/** Tags are read from the raw channel name only; nothing is guessed. */
export function parseChannelName(raw: string): ParsedName {
  let clean = String(raw ?? '');
  let quality: string | null = null;
  const q = clean.match(/\((720p|1080p|480p|2160p)\)/i);
  if (q) { quality = q[1].toLowerCase(); clean = clean.replace(q[0], ''); }
  const geoBlocked = /\[geo-blocked\]/i.test(clean);
  clean = clean.replace(/\[geo-blocked\]/gi, '');
  const not247 = /\[not 24\/7\]/i.test(clean);
  clean = clean.replace(/\[not 24\/7\]/gi, '').replace(/\s+/g, ' ').trim();
  const words = clean.split(' ').filter(Boolean);
  const initials = ((words[0]?.[0] ?? '?') + (words[1]?.[0] ?? words[0]?.[1] ?? '')).toUpperCase();
  return { clean: clean || String(raw ?? ''), quality, geoBlocked, not247, initials };
}

export interface Cell {
  /** First program in the cell (merged cells keep every slot in `slots`). */
  program: Program;
  slots: Program[];
  title: string;
  startMin: number;
  endMin: number;
}

export interface GuideRowModel {
  key: string;
  channel: ScheduleChannel;
  kind: RowKind;
  parsed: ParsedName;
  cells: Cell[];
  /** End of the last real program (minutes from local midnight); null for LIVE rows. */
  endMin: number | null;
}

function toCell(program: Program, nowMs: number): Cell | null {
  const { sHour, eHour } = localHours(program, nowMs);
  if (!Number.isFinite(sHour) || !Number.isFinite(eHour) || eHour <= sHour) return null;
  return { program, slots: [program], title: program.title, startMin: Math.round(sHour * 60), endMin: Math.round(eHour * 60) };
}

/** Display-only merge: back-to-back slots with the same title become one cell. Underlying programs are untouched. */
export function mergeSameTitle(cells: Cell[]): Cell[] {
  const out: Cell[] = [];
  for (const c of cells) {
    const prev = out[out.length - 1];
    if (prev && prev.title === c.title && prev.endMin === c.startMin) {
      out[out.length - 1] = { ...prev, slots: [...prev.slots, ...c.slots], endMin: c.endMin };
    } else out.push(c);
  }
  return out;
}

export function classifyRow(guideId: string, channel: ScheduleChannel, cells: Cell[]): RowKind {
  if (guideId === 'live-tv') {
    const allLive = channel.programs.length > 0 && channel.programs.every(isLiveStream);
    const allDay = cells.length <= 1 && cells.every((c) => c.endMin - c.startMin >= 20 * 60);
    return allLive || allDay ? 'LIVE' : 'GUIDE';
  }
  return 'AJN LOOP';
}

export function buildRows(guideId: string, channels: ScheduleChannel[], nowMs: number): GuideRowModel[] {
  const rows: GuideRowModel[] = [];
  for (const channel of channels) {
    if (channel.libraryOnly) continue;
    const cells = mergeSameTitle(
      channel.programs.map((p) => toCell(p, nowMs)).filter((c): c is Cell => c !== null).sort((a, b) => a.startMin - b.startMin),
    );
    const kind = classifyRow(guideId, channel, cells);
    rows.push({
      key: `${guideId}:${channel.id}`,
      channel, kind, cells,
      parsed: parseChannelName(channel.name),
      endMin: kind === 'LIVE' || cells.length === 0 ? null : Math.min(MINUTES_PER_DAY, cells[cells.length - 1].endMin),
    });
  }
  return rows;
}

export function nowMinutes(nowMs: number): number {
  const d = new Date(nowMs);
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
}

/** Window start for "follow now": 30 minutes before now, snapped down to the half hour, kept inside the day. */
export function followStartMin(nowMin: number): number {
  const raw = Math.floor((nowMin - 30) / 30) * 30;
  return Math.max(0, Math.min(MINUTES_PER_DAY - WINDOW_MIN, raw));
}

/** Latest end among timed rows, or null when no row has a timed schedule. */
export function maxEndMin(rows: GuideRowModel[]): number | null {
  let m: number | null = null;
  for (const r of rows) if (r.endMin !== null && (m === null || r.endMin > m)) m = r.endMin;
  return m;
}

/** Scrub by `delta` minutes. The window may not start before 0 or past the last real schedule end. */
export function scrubStart(current: number, delta: number, maxEnd: number | null): number {
  const hi = Math.max(0, Math.min(MINUTES_PER_DAY - STEP_MIN, (maxEnd ?? MINUTES_PER_DAY) - STEP_MIN));
  return Math.max(0, Math.min(hi, current + delta));
}

export function canScrubLater(current: number, maxEnd: number | null): boolean {
  return scrubStart(current, STEP_MIN, maxEnd) > current;
}

/** The cell on air at nowMin, if any. */
export function cellAt(row: GuideRowModel, nowMin: number): Cell | null {
  return row.cells.find((c) => c.startMin <= nowMin && c.endMin > nowMin) ?? null;
}

export function visibleCells(row: GuideRowModel, startMin: number): Cell[] {
  return row.cells.filter((c) => c.endMin > startMin && c.startMin < startMin + WINDOW_MIN);
}

/** True when the real schedule ends inside the shown window, so an explicit end-cap is drawn. */
export function showsEndCap(row: GuideRowModel, startMin: number): boolean {
  return row.endMin !== null && row.endMin > startMin && row.endMin <= startMin + WINDOW_MIN && row.endMin < MINUTES_PER_DAY;
}

export function formatClock(min: number): string {
  const t = ((Math.round(min) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const h24 = Math.floor(t / 60), m = t % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${h24 >= 12 ? 'PM' : 'AM'}`;
}

/** "8:00 AM – 9:30 AM", or "All day" for a full-day block. */
export function formatRange(startMin: number, endMin: number): string {
  return endMin - startMin >= MINUTES_PER_DAY ? 'All day' : `${formatClock(startMin)} – ${formatClock(endMin)}`;
}

/** Title with a merged-slot count; "N x M min" only when every slot is the same length, otherwise "N slots". */
export function cellLabel(c: Cell): string {
  if (c.slots.length < 2) return c.title;
  const lens = c.slots.map((p) => { const h = localHours(p); return Math.round((h.eHour - h.sHour) * 60); });
  const same = lens.every((l) => l === lens[0]);
  return same ? `${c.title} (${c.slots.length} x ${lens[0]} min)` : `${c.title} (${c.slots.length} slots)`;
}

export function formatRemaining(endMin: number, nowMin: number): string {
  const diff = Math.max(0, Math.round(endMin - nowMin));
  const h = Math.floor(diff / 60), m = diff % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m left`;
  return h > 0 ? `${h}h left` : `${m}m left`;
}

export function progressPct(cell: Cell, nowMin: number): number {
  const span = cell.endMin - cell.startMin;
  return span <= 0 ? 0 : Math.max(0, Math.min(100, ((nowMin - cell.startMin) / span) * 100));
}

/** Jump-to-channel search: name or group, case-insensitive. */
export function searchRows(rows: GuideRowModel[], query: string): GuideRowModel[] {
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((r) => r.parsed.clean.toLowerCase().includes(q) || (r.channel.group ?? '').toLowerCase().includes(q));
}

export function groupCounts(rows: GuideRowModel[], limit = 14): { group: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of rows) { const g = r.channel.group; if (g) counts.set(g, (counts.get(g) ?? 0) + 1); }
  return [...counts.entries()].map(([group, count]) => ({ group, count })).sort((a, b) => b.count - a.count || a.group.localeCompare(b.group)).slice(0, limit);
}
