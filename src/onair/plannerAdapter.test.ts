// Planner-to-segments adapter (no music). DEMO talk/clip lengths, real station-ID manifest. Run: npx tsx src/onair/plannerAdapter.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPlannerDay, dayKeyAt, segmentsAfter, PER_DAY } from './plannerAdapter';
import stationIds from '../data/stationIds.json';
import { denverMs, hhmm } from './denverClock';

const DATE = '2026-12-14';
const slot = (n: number, min: number) => ({ showId: `show${n}`, showName: `Show ${n} (podcast)`, channelId: `ch${n}`, programId: `prog${n}`, guid: `g${n}`, title: `Episode ${n}`, src: `https://example.test/ep${n}.mp3`, durationSeconds: min * 60, publishedMs: denverMs(DATE, 3), label: '', artUrl: '' });
const edition = { editionId: 'e1', dateKey: DATE, startMs: denverMs(DATE, 5), endMs: denverMs(DATE, 29), lengthMs: 0, loopEndMs: 0, loop: [40, 52, 35, 61, 44, 38, 70, 30, 55, 48].map((m, i) => slot(i + 1, m)), tail: [] } as never;
const fc = (kind: string, i: number, dur: number, extra: Record<string, unknown> = {}) => ({ kind, channelId: `c-${kind}`, channel: (extra.channel as string) ?? kind, showId: `${kind}${i}`, title: `${kind} ${i}`, src: `https://example.test/${kind}${i}.mp3`, startSec: 0, durSec: dur, clipDate: null, ...extra });
const many = (kind: string, n: number, dur: number, ch?: string) => Array.from({ length: n }, (_, i) => fc(kind, i, dur + (i % 5) * 7, { channel: ch ?? kind }));
const pool = { schemaVersion: 1, builtAt: 'x', news: many('news', 40, 280), long: many('long', 3, 3 * 3600, 'INFO WARS SURVIVAL'), quash: many('quash', 3, 2400), talk: [...many('talk', 3, 5400, 'Coast to Coast AM')], harvey: many('harvey', 80, 225), rush: many('rush', 6, 3400), ajfresh: many('ajfresh', 2, 10200, 'The Alex Jones Show'),
  otr: Array.from({ length: 80 }, (_, i) => ({ ...fc('otr', i, [1800, 2750, 1500, 2640][i % 4], { channel: ['SUSPENSE', 'CBS Radio Mystery Theater', 'Dimension X', 'CBS Radio Mystery Theater'][i % 4] }), family: (['suspense', 'cbs', 'dimx', 'cbs'] as const)[i % 4] })), missing: [] } as never;
const build = (dateKey = DATE) => buildPlannerDay({ edition, pool, stationIds: stationIds as never, dateKey });

test('the day builds with no music segment, is contiguous and every segment is playable', () => {
  const b = build(); assert.ok(b.ok, b.reason);
  const s = b.segments; assert.ok(s.length > 80);
  for (let i = 1; i < s.length; i++) assert.equal(s[i].startMs, s[i - 1].endMs, `gap at ${i}`);
  for (const g of s) { assert.notEqual(g.type, 'music'); assert.ok(g.src, g.name); assert.ok(g.durationMs > 0); }
  assert.equal(new Set(s.map((g) => g.id)).size, s.length);
  assert.ok(hhmm(s[0].startMs).startsWith('05:00'));
});
test('old-time radio episodes are in the day (overnight at least) and station IDs use the real files', () => {
  const b = build();
  assert.ok(b.segments.filter((g) => g.plannerKind === 'otr').length >= 5);
  const known = new Set((stationIds as { items: { file: string }[] }).items.map((i) => `/audio/station-ids/${i.file}`));
  for (const g of b.segments.filter((x) => x.plannerKind === 'station-id')) assert.ok(known.has(g.src as string), g.src);
});
test('the rotation moves on each day (no stored state): tomorrow starts later in the Paul Harvey pool', () => {
  const a = build('2026-12-14').segments.filter((g) => g.plannerKind === 'paul-harvey').map((g) => g.src);
  const b = build('2026-12-15').segments.filter((g) => g.plannerKind === 'paul-harvey').map((g) => g.src);
  assert.ok(a.length > 10 && b.length > 10);
  assert.notEqual(a[0], b[0]);
  assert.equal(PER_DAY.harvey, 30);
});
test('missing inputs give a plain reason, never an invented day', () => {
  assert.equal(buildPlannerDay({ edition: null, pool, stationIds: stationIds as never }).ok, false);
  assert.match(buildPlannerDay({ edition, pool: null, stationIds: stationIds as never }).reason, /filler pool/);
});
test('dayKeyAt: before 05:00 Denver is still the previous broadcast day', () => {
  assert.equal(dayKeyAt(denverMs('2026-12-02', 3)), '2026-12-01'); assert.equal(dayKeyAt(denverMs('2026-12-02', 6)), '2026-12-02');
});
test('segmentsAfter keeps order and starts at the cut point', () => {
  const b = build(); const after = b.segments[40].endMs; const part = segmentsAfter(b, after);
  assert.ok(part.length > 0 && part[0].startMs >= after);
  for (let i = 1; i < part.length; i++) assert.equal(part[i].startMs, part[i - 1].endMs);
});

test('every station ID in a built day is the shortest manifest ID (5.85 s), never the long daypart cuts', () => {
  const items = (stationIds as { items: { kind: string; seconds: number; file: string }[] }).items.filter((i) => i.kind === 'station-id');
  const shortest = items.reduce((a, b) => (b.seconds < a.seconds ? b : a));
  const ids = build().segments.filter((x) => x.plannerKind === 'station-id');
  assert.ok(ids.length > 0);
  for (const g of ids) { assert.equal(g.src, `/audio/station-ids/${shortest.file}`); assert.equal(g.durationMs, Math.round(shortest.seconds * 1000)); }
});
