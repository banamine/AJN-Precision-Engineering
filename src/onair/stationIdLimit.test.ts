// A station ID is never longer than 6 s and never repeats to fill time. Run: npx tsx src/onair/stationIdLimit.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPlannerDay, STATION_ID_MAX_SEC } from './plannerAdapter';
import stationIds from '../data/stationIds.json';
import { denverMs } from './denverClock';
import { existsSync } from 'node:fs';

const DATE = '2026-12-14';
const slot = (n: number, min: number) => ({ showId: `show${n}`, showName: `Show ${n} (podcast)`, channelId: `ch${n}`, programId: `prog${n}`, guid: `g${n}`, title: `Episode ${n}`, src: `https://example.test/${n}.mp3`, durationSeconds: min * 60, publishedMs: denverMs(DATE, 3), label: 'today' });
const fc = (kind: string, i: number, dur: number, channel: string) => ({ kind, channelId: `c-${kind}`, channel, showId: `${kind}${i}`, title: `${kind} ${i}`, src: `https://example.test/${kind}${i}.mp3`, startSec: 0, durSec: dur, clipDate: null });
const many = (kind: string, n: number, dur: number, ch?: string) => Array.from({ length: n }, (_, i) => fc(kind, i, dur + (i % 5) * 7, ch ?? kind));
const mk = (editionMin: number[], newsN: number, phN: number) => ({
  edition: { editionId: 'e1', dateKey: DATE, startMs: denverMs(DATE, 5), endMs: denverMs(DATE, 29), lengthMs: 0, loopEndMs: 0, loop: editionMin.map((m, i) => slot(i + 1, m)), tail: [] },
  pool: { schemaVersion: 1, builtAt: 'x', news: many('news', newsN, 280), long: many('long', 3, 3 * 3600, 'INFO WARS SURVIVAL'), quash: many('quash', 3, 2400), talk: many('talk', 3, 5400, 'Coast to Coast AM'),
    harvey: many('harvey', phN, 240, 'Paul Harvey'), rush: many('rush', 6, 5400, 'Rush Limbaugh'), ajfresh: many('ajfresh', 3, 7200, 'The Alex Jones Show'),
    otr: Array.from({ length: 80 }, (_, i) => fc('otr', i, [1800, 2750, 1500, 2640][i % 4], ['SUSPENSE', 'CBS Radio Mystery Theater', 'Dimension X', 'CBS Radio Mystery Theater'][i % 4])) },
});
const check = (b: ReturnType<typeof buildPlannerDay>, label: string) => {
  if (!b.ok) return; // a day that cannot be built plays no ID at all
  const s = b.segments, ids = s.filter((g) => g.plannerKind === 'station-id');
  for (const g of ids) {
    assert.ok(g.durationMs <= STATION_ID_MAX_SEC * 1000, `${label}: ID ${g.durationMs} ms`);
    assert.ok((g.endOffsetSec ?? 99) <= STATION_ID_MAX_SEC, `${label}: no 6 s stop`);
    assert.ok(existsSync('public' + (g.src as string)), `${label}: file ${g.src}`);
  }
  for (let i = 1; i < s.length; i++) if (s[i].plannerKind === 'station-id') assert.notEqual(s[i - 1].plannerKind, 'station-id', `${label}: two IDs in a row at ${i}`);
  for (let i = 1; i < ids.length; i++) assert.ok(ids[i].startMs - ids[i - 1].startMs >= 60_000, `${label}: two IDs within a minute`);
};
test('IDs are at most 6 s and never repeat, across normal, short and starved days', () => {
  for (const d of ['2026-12-14', '2026-12-15', '2026-12-16']) {
    for (const [ed, n, p] of [[[40, 52, 35, 61, 44, 38, 70, 30, 55, 48], 40, 40], [[20, 25], 3, 2], [[45], 0, 0], [[90, 120, 15], 6, 6]] as [number[], number, number][]) {
      const c = mk(ed, n, p); check(buildPlannerDay({ ...c, stationIds: stationIds as never, dateKey: d } as never), `${d}/${ed.length}/${n}/${p}`);
    }
  }
});
test('a manifest with only long IDs plays no station ID at all', () => {
  const longOnly = { ...(stationIds as object), items: (stationIds as { items: { seconds: number }[] }).items.filter((i) => i.seconds > 6) };
  const b = buildPlannerDay({ ...mk([40, 52, 35, 61, 44, 38, 70, 30, 55, 48], 40, 40), stationIds: longOnly as never, dateKey: DATE } as never);
  if (b.ok) assert.equal(b.segments.filter((g) => g.plannerKind === 'station-id').length, 0);
});
test('the normal day really contains station IDs (the check is not empty)', () => {
  const b = buildPlannerDay({ ...mk([40, 52, 35, 61, 44, 38, 70, 30, 55, 48], 40, 40), stationIds: stationIds as never, dateKey: DATE } as never);
  assert.ok(b.ok, b.reason);
  const ids = b.segments.filter((g) => g.plannerKind === 'station-id');
  console.log('station IDs in a normal day:', ids.length, 'longest ms:', Math.max(...ids.map((g) => g.durationMs)));
  assert.ok(ids.length >= 10);
});
