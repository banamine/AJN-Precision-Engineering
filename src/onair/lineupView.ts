/* Pure view of the 24-hour day for the "Today's Lineup" panel. No React, no wall clock: callers pass `nowMs`.
 * Input is the run of show that is actually playing (the same list the player seeks in), so the panel can never disagree with the audio.
 * One row per show (a show cut into several blocks by music breaks is one row), one row per clip, and the music / station-ID stretches between them as one row. */
import type { Segment } from './runOfShow';
import { dayKeyAt } from './plannerAdapter';

export type LineupKind = 'show' | 'clip' | 'music';
export interface LineupRow { key: string; kind: LineupKind; title: string; sub: string; startMs: number; endMs: number }

/** Room on one page, in full rows. Music stretches count as LINEUP_MUSIC_WEIGHT of a row. */
export const LINEUP_PAGE_BUDGET = 6.5;
export const LINEUP_MUSIC_WEIGHT = 0.34;
export const LINEUP_PAGE_MS = 15_000;

const DENVER_TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', hour: 'numeric', minute: '2-digit', hour12: true });
/** "6:30 AM" in Denver time. */
export const lineupTime = (ms: number): string => DENVER_TIME.format(new Date(ms)).replace(/\s+/g, ' ');

function kindOfSegment(s: Segment): LineupKind {
  const pk = (s as { plannerKind?: string }).plannerKind;
  if (pk === 'talk') return 'show';
  if (pk) return 'clip';
  return s.filler ? 'clip' : 'show';
}

export function buildLineup(list: readonly Segment[], driftMs = 0): LineupRow[] {
  const rows: LineupRow[] = [];
  let gap: { startMs: number; endMs: number; songs: number; ids: number; live: boolean } | null = null;
  let last: LineupRow | null = null;
  const flushGap = (): void => {
    if (!gap) return;
    const what = gap.live && !gap.songs ? 'Live music' : 'Music';
    rows.push({ key: `gap-${gap.startMs}`, kind: 'music', title: gap.ids ? `${what} + station ID` : what, sub: '', startMs: gap.startMs, endMs: gap.endMs });
    gap = null;
  };
  for (const s of list) {
    const st = s.startMs + driftMs; const en = s.endMs + driftMs;
    const pk = (s as { plannerKind?: string }).plannerKind;
    if (s.type === 'music' || pk === 'station-id') {
      gap = gap ?? { startMs: st, endMs: en, songs: 0, ids: 0, live: false };
      gap.endMs = en;
      if (pk === 'station-id') gap.ids += 1; else if (pk === 'backup') gap.live = true; else gap.songs += 1;
      continue;
    }
    const key = s.programId ?? s.id;
    if (last && last.key === key) { gap = null; last.endMs = en; continue; } // the same show carrying on after a music break
    flushGap();
    const row: LineupRow = { key, kind: kindOfSegment(s), title: s.name, sub: s.episodeTitle ?? '', startMs: st, endMs: en };
    rows.push(row); last = row;
  }
  flushGap();
  return rows;
}

/** Rows of the broadcast day (05:00 to 05:00 Denver) that `nowMs` is in. */
export function rowsOfDay(rows: readonly LineupRow[], nowMs: number): LineupRow[] {
  const key = dayKeyAt(nowMs);
  return rows.filter((r) => dayKeyAt(r.startMs) === key || (r.startMs <= nowMs && nowMs < r.endMs));
}

/** Index of the row on air at `nowMs` (the latest row that has started when none contains it); -1 when nothing has started. */
export function currentRowIndex(rows: readonly LineupRow[], nowMs: number): number {
  let idx = -1;
  for (let i = 0; i < rows.length; i++) { if (rows[i].startMs <= nowMs) idx = i; else break; }
  return idx;
}

/** How much room a row takes: a show or clip is a full row, a music stretch is a thin one. */
export const rowWeight = (r: LineupRow): number => (r.kind === 'music' ? LINEUP_MUSIC_WEIGHT : 1);

/** Fixed pages of the day: rows are packed in order until a page holds `budget` worth of room. Depends only on the rows. */
export function lineupPageBreaks(rows: readonly LineupRow[], budget = LINEUP_PAGE_BUDGET): number[] {
  const starts: number[] = [0]; let used = 0;
  for (let i = 0; i < rows.length; i++) {
    const w = rowWeight(rows[i]);
    if (used > 0 && used + w > budget + 1e-9) { starts.push(i); used = 0; }
    used += w;
  }
  return starts;
}

export interface LineupPage { rows: LineupRow[]; pageIndex: number; pageCount: number; currentKey: string | null }
/**
 * Which page to show. The page that holds the row on air comes first when the panel appears (`turnStartMs`),
 * then the following pages, one every `pageMs`, wrapping round the day.
 */
export function lineupPageAt(rows: readonly LineupRow[], nowMs: number, turnStartMs: number, budget = LINEUP_PAGE_BUDGET, pageMs = LINEUP_PAGE_MS): LineupPage {
  const starts = lineupPageBreaks(rows, budget);
  const pageCount = starts.length;
  const cur = currentRowIndex(rows, nowMs);
  let curPage = 0;
  if (cur >= 0) for (let k = 0; k < starts.length; k++) if (starts[k] <= cur) curPage = k;
  const step = Math.max(0, Math.floor((nowMs - turnStartMs) / pageMs));
  const pageIndex = (curPage + step) % pageCount;
  const from = starts[pageIndex]; const to = pageIndex + 1 < pageCount ? starts[pageIndex + 1] : rows.length;
  return { rows: rows.slice(from, to), pageIndex, pageCount, currentKey: cur >= 0 ? rows[cur].key + '@' + rows[cur].startMs : null };
}
