// Rush slot selection (23a): role filter, one per year, rank spread, exact-day preference. Run: npx tsx src/onair/rushPick.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickRush } from './plannerAdapter';
import { pickRushEpisodes } from '../../server/audioChannels';
import rushIndex from '../data/rushIndex.json';

const clip = (date: string, hour = 1) => ({ kind: 'rush', channelId: 'rush-on-this-day', channel: 'Rush Limbaugh', showId: 'r', title: `Rush Limbaugh — ${date} (Hour ${hour})`, src: `https://x.test/${date}-${hour}.mp3`, startSec: 0, durSec: 3480, clipDate: date });
const years = (a: number, b: number, md = '12-10') => Array.from({ length: b - a + 1 }, (_, i) => `${a + i}-${md}`);

test('twelve years: five slots spread by rank, oldest to newest, one hour per year', () => {
  const pool = years(2005, 2016).flatMap((d) => [clip(d, 2), clip(d, 1), clip(d, 3)]);
  const r = pickRush(pool as any, '2026-12-10');
  assert.deepEqual(r.years, [2005, 2008, 2011, 2013, 2016]); // round(i*11/4) = 0,3,6,8,11
});

test('deterministic and exact day preferred over nearby dates', () => {
  const pool = [...years(2006, 2012), ...years(2005, 2016, '12-11')].map((d) => clip(d));
  const a = pickRush(pool as any, '2026-12-10'); const b = pickRush([...pool].reverse() as any, '2026-12-10');
  assert.equal(a.exact, true);
  assert.deepEqual(a.slots.map((c) => c?.src), b.slots.map((c) => c?.src));
  assert.ok(a.slots.every((c) => c && c.clipDate!.endsWith('12-10')));
});

test('fewer than five years plays all of them, other slots empty (Feb 29: 2008, 2012, 2016)', () => {
  const r = pickRush(['2008-02-29', '2012-02-29', '2016-02-29'].map((d) => clip(d)) as any, '2028-02-29');
  assert.deepEqual(r.years, [2008, 2012, 2016]);
  assert.equal(r.slots.filter(Boolean).length, 3);
});

test('no exact day: falls back to what exists and says so (exact=false)', () => {
  const r = pickRush(years(2005, 2010, '12-11').map((d) => clip(d)) as any, '2026-12-10');
  assert.equal(r.exact, false);
  assert.equal(r.slots.filter(Boolean).length, 5);
});

test('server pickRushEpisodes: full shows only, one per year, oldest first, on the real index', () => {
  for (const md of ['2026-12-10', '2026-12-14', '2026-03-15', '2026-07-04', '2028-02-29']) {
    const eps = pickRushEpisodes(rushIndex as any, new Date(`${md}T12:00:00Z`));
    assert.ok(eps.length > 0);
    assert.ok(eps.every((e) => e.role !== 'morning-update'));
    assert.equal(new Set(eps.map((e) => e.year)).size, eps.length);
    assert.deepEqual(eps.map((e) => e.date), [...eps.map((e) => e.date)].sort());
  }
  const dec10 = pickRushEpisodes(rushIndex as any, new Date('2026-12-10T12:00:00Z'));
  assert.equal(dec10.filter((e) => e.date.endsWith('12-10')).length, 8); // every full show dated Dec 10 is included; other years fill with their nearest date
});
