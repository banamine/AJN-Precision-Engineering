import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLineup, rowsOfDay, currentRowIndex, lineupPageAt, lineupPageBreaks, lineupTime } from './lineupView';
import type { Segment } from './runOfShow';
import { segmentsFrom } from './plannerAdapter';

const T = (h: number, m = 0, d = 12): number => Date.UTC(2027, 0, d, h + 7, m);   // Denver clock time, January (UTC-7)
let n = 0;
const seg = (o: Partial<Segment> & { type: 'podcast' | 'music'; startMs: number; endMs: number }): Segment => ({ id: `s${n++}`, name: 'x', ...o } as unknown as Segment);
const talk = (name: string, programId: string, startMs: number, endMs: number): Segment => seg({ type: 'podcast', name, programId, startMs, endMs, plannerKind: 'talk', episodeTitle: `${name} ep` });
const music = (startMs: number, endMs: number): Segment => seg({ type: 'music', name: 'Music', startMs, endMs, plannerKind: 'music' });
const sid = (startMs: number, endMs: number): Segment => seg({ type: 'podcast', name: 'AJN Station ID', programId: `sid${n}`, startMs, endMs, plannerKind: 'station-id', filler: true });

const list = [
  talk('Red Eye Radio', 'p-red', T(5), T(5, 20)), music(T(5, 20), T(5, 27)), sid(T(5, 27), T(5, 28)), talk('Red Eye Radio', 'p-red', T(5, 28), T(6)),
  music(T(6), T(6, 10)), talk('The Kuhner Report', 'p-kuh', T(6, 10), T(7, 30)),
  seg({ type: 'podcast', name: 'Rush', programId: 'rush1', startMs: T(7, 30), endMs: T(7, 40), plannerKind: 'rush-on-this-day', filler: true }),
  music(T(7, 40), T(8)), talk('Kyle Seraphin', 'p-kyle', T(8), T(9)),
  talk('Late', 'p-late', T(2, 0, 13), T(3, 0, 13)),
];

test('a show cut by a music break and a station ID is one row; gaps between shows are one music row', () => {
  const rows = buildLineup(list);
  assert.deepEqual(rows.map((r) => `${r.kind}:${r.title}`), ['show:Red Eye Radio', 'music:Music', 'show:The Kuhner Report', 'clip:Rush', 'music:Music', 'show:Kyle Seraphin', 'show:Late']);
  assert.equal(rows[0].startMs, T(5)); assert.equal(rows[0].endMs, T(6));
});
test('a station ID in a gap between two shows is named in the music row', () => {
  const rows = buildLineup([talk('A', 'a', T(9), T(10)), music(T(10), T(10, 5)), sid(T(10, 5), T(10, 6)), talk('B', 'b', T(10, 6), T(11))]);
  assert.deepEqual(rows.map((r) => r.title), ['A', 'Music + station ID', 'B']);
});
test('rows are limited to the broadcast day that now is in (05:00 to 05:00 Denver)', () => {
  const l2 = [...list, talk('Next day', 'p-next', T(6, 0, 13), T(7, 0, 13)), talk('Day before', 'p-prev', T(20, 0, 11), T(21, 0, 11))];
  const rows = rowsOfDay(buildLineup(l2), T(9));
  assert.ok(rows.some((r) => r.title === 'Late'), '02:00 on the 13th is still the broadcast day that began 05:00 on the 12th');
  assert.ok(!rows.some((r) => r.title === 'Next day'), '06:00 on the 13th is the next broadcast day');
  assert.ok(!rows.some((r) => r.title === 'Day before'));
});
test('current row follows the clock exactly', () => {
  const rows = rowsOfDay(buildLineup(list), T(6, 30));
  assert.equal(rows[currentRowIndex(rows, T(6, 30))].title, 'The Kuhner Report');
  assert.equal(rows[currentRowIndex(rows, T(6, 10))].title, 'The Kuhner Report');
  assert.equal(rows[currentRowIndex(rows, T(6, 10) - 1)].kind, 'music');
  assert.equal(currentRowIndex(rows, T(4)), -1);
});
test('refresh gives the same row for the same instant: nothing depends on when the page loaded', () => {
  const a = rowsOfDay(buildLineup(list), T(7, 45)); const b = rowsOfDay(buildLineup([...list]), T(7, 45));
  assert.deepEqual(a, b);
});
test('paging: current page first, then the following pages every 15 s, wrapping', () => {
  const many = Array.from({ length: 40 }, (_, i) => talk(`Show ${i}`, `p${i}`, T(5) + i * 1_800_000, T(5) + (i + 1) * 1_800_000));
  const rows = rowsOfDay(buildLineup(many), T(5));
  const now = T(5) + 14 * 1_800_000 + 60_000;               // Show 14 is on air; 6 shows per page puts it on page 2 (rows 12-17)
  assert.equal(lineupPageAt(rows, now, now).pageIndex, 2);
  assert.equal(lineupPageAt(rows, now + 14_999, now).pageIndex, 2);
  assert.equal(lineupPageAt(rows, now + 15_000, now).pageIndex, 3);
  assert.equal(lineupPageAt(rows, now, now).pageCount, 7);
  assert.equal(lineupPageAt(rows, now + 15_000 * 5, now).pageIndex, 0);   // wraps
  assert.equal(lineupPageAt(rows, now, now).rows.length, 6);
  assert.ok(lineupPageAt(rows, now, now).rows.some((r) => r.title === 'Show 14'));
});
test('paging: thin music rows share a page with shows, every row is on exactly one page', () => {
  const rows = rowsOfDay(buildLineup(list), T(6, 30));
  const starts = lineupPageBreaks(rows);
  const seen: string[] = [];
  for (let k = 0; k < starts.length; k++) seen.push(...rows.slice(starts[k], starts[k + 1] ?? rows.length).map((r) => r.key + r.startMs));
  assert.equal(seen.length, rows.length); assert.equal(new Set(seen).size, rows.length);
  const alt = Array.from({ length: 30 }, (_, i) => (i % 2 ? music(T(5) + i * 600_000, T(5) + (i + 1) * 600_000) : talk(`S${i}`, `q${i}`, T(5) + i * 600_000, T(5) + (i + 1) * 600_000)));
  const r2 = rowsOfDay(buildLineup(alt), T(5));
  assert.ok(lineupPageAt(r2, T(5), T(5)).rows.length >= 7, 'a page of alternating shows and music holds more than six rows');
});
test('time label is Denver 12-hour', () => { assert.equal(lineupTime(T(6, 5)), '6:05 AM'); assert.equal(lineupTime(T(18, 30)), '6:30 PM'); });

test('adding a newer plan mid-day keeps the clock: only what starts after the cut, never a restart from the first show', () => {
  const day = [talk('Red Eye Radio', 'p-red', T(5), T(6)), talk('Pat Gray', 'p-pat', T(6), T(7)), talk('The Kuhner Report', 'p-kuh', T(7), T(8)), talk('Kyle Seraphin', 'p-kyle', T(8), T(9))];
  const out = segmentsFrom(day, T(7));
  assert.deepEqual(out.map((s) => s.name), ['The Kuhner Report', 'Kyle Seraphin']);
  assert.equal(out[0].startMs, T(7)); assert.equal(out[0].index, 1);
  assert.ok(!out.some((s) => s.name === 'Red Eye Radio'));
});
