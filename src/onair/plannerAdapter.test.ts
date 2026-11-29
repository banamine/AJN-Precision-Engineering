// Phase 5: the planner-to-segments adapter, with the real song list and real station-ID manifest and DEMO talk/clip lengths.
// Run: npx tsx src/onair/plannerAdapter.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPlannerDay, dayKeyAt, segmentsAfter } from './plannerAdapter';
import songsData from '../data/onAirSongs.json';
import stationIds from '../data/stationIds.json';
import type { MusicTrack } from './musicLibrary';
import { denverMs, hhmm } from './denverClock';

const songs = songsData as unknown as MusicTrack[];
const genres = new Set(songs.map((t) => t.genre));
const DATE = '2026-12-01';
const slot = (n: number, min: number) => ({ showId: `show${n}`, showName: `Show ${n} (podcast)`, channelId: `ch${n}`, programId: `prog${n}`, guid: `g${n}`, title: `Episode ${n}`, src: `https://example.test/ep${n}.mp3`, publishedMs: null, durationSeconds: min * 60, durationSource: 'rss' as const, startMs: 0, endMs: 0, label: 'NEW' as never });
const edition = { editionId: 'e1', dateKey: DATE, startMs: denverMs(DATE, 5), endMs: denverMs(DATE, 29), lengthMs: 0, loopEndMs: 0, loop: [62, 48, 95, 35, 70, 120, 55, 40, 85, 66, 30, 75, 90, 52].map((m, i) => slot(i + 1, m)), tail: [], shelves: { new: [], missed: [], notInLoop: [] } } as never;
const fc = (kind: string, i: number, dur: number, extra: Record<string, unknown> = {}) => ({ kind, channelId: `c-${kind}`, channel: (extra.channel as string) ?? kind, showId: `${kind}${i}`, title: `${kind} ${i}`, src: `https://example.test/${kind}${i}.mp3`, startSec: 0, durSec: dur, clipDate: `20${10 + i}-12-01` });
const many = (kind: string, n: number, dur: number, ch?: string) => Array.from({ length: n }, (_, i) => fc(kind, i, dur, { channel: ch ?? kind }));
const pool = { schemaVersion: 1, builtAt: 'x', news: many('news', 6, 300), long: many('long', 3, 3 * 3600, 'INFO WARS SURVIVAL'), quash: many('quash', 3, 700), talk: [...many('talk', 3, 5400, 'Coast to Coast AM'), ...many('talk', 3, 5400, 'Long John Nebel'), ...many('talk', 3, 5400, 'New World Order Exposed (1969)')], harvey: many('harvey', 5, 240), rush: many('rush', 6, 2200), ajfresh: many('ajfresh', 3, 3 * 3600), missing: [] } as never;
const build = () => buildPlannerDay({ edition, pool, songs, genres, stationIds: stationIds as never, backupStations: ['Classic Rock 109', 'Classic Hits 109'], seed: 11 });

test('song list: 224 real songs, 20 VØNTAK, no Global Morning Feed, every file under the archive item', () => {
  assert.equal(songs.length, 224);
  assert.equal(songs.filter((t) => t.artist === 'VØNTAK').length, 20);
  assert.ok(!songs.some((t) => /Global_Morning/i.test(t.file)));
  assert.ok(songs.every((t) => t.file.startsWith('/download/capture-25-april-2026-03-06-58-pm-00000/') && (t.durationSec as number) > 60 && t.durationSource === 'verified'));
  for (const name of ['Teddy Swims', 'Coldplay', 'Calvin Harris', 'LMBSA', 'The Alan Parsons Project']) assert.ok(songs.some((t) => t.artist.includes(name) && (t.weight ?? 1) >= 3), name);
});

test('the day builds, is contiguous and every segment is playable', () => {
  const b = build();
  assert.ok(b.ok, b.reason);
  const s = b.segments;
  assert.ok(s.length > 100);
  for (let i = 1; i < s.length; i++) assert.equal(s[i].startMs, s[i - 1].endMs, `gap at ${i}`);
  for (const g of s) {
    assert.ok(g.durationMs > 0 && g.endMs - g.startMs === g.durationMs);
    if (g.type === 'podcast') assert.ok(g.src, g.name);
    if (g.type === 'music' && g.plannerKind === 'music') { assert.ok(g.plannedTracks && g.plannedTracks.length > 0); assert.equal(g.durationMs, g.plannedTracks!.reduce((a, t) => a + t.durationMs, 0)); assert.equal(g.plannedSource, 'Library'); }
  }
  assert.equal(new Set(s.map((g) => g.id)).size, s.length, 'unique ids');
});

test('talk that the planner stops for a break carries an exact stop second; station IDs use the real files', () => {
  const b = build();
  const stops = b.segments.filter((g) => g.plannerKind === 'talk' && typeof g.endOffsetSec === 'number');
  assert.ok(stops.length > 10);
  for (const g of stops) assert.ok((g.endOffsetSec as number) > (g.startOffsetSec ?? 0));
  const ids = b.segments.filter((g) => g.plannerKind === 'station-id');
  assert.ok(ids.length >= 1);
  const known = new Set((stationIds as { items: { file: string }[] }).items.map((i) => `/audio/station-ids/${i.file}`));
  for (const g of ids) assert.ok(known.has(g.src as string), g.src);
});

test('the day starts at 05:00 Denver and the first library music is reported', () => {
  const b = build();
  assert.ok(hhmm(b.segments[0].startMs).startsWith('05:00'));
  const firstMusic = b.segments.find((g) => g.plannerKind === 'music');
  assert.ok(firstMusic);
  console.log(`first library block: ${hhmm(firstMusic!.startMs)} (${firstMusic!.plannedTracks!.map((t) => `${t.artist} - ${t.title}`).join(' / ')})`);
  console.log(`segments: ${b.segments.length}, summary:`, JSON.stringify(b.summary));
  console.log('notes:', b.notes.slice(0, 6));
});

test('favourites are drawn more often than their share of the list', () => {
  let fav = 0, total = 0, vont = 0;
  const byId = new Map(songs.map((t) => [t.file, t]));
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = buildPlannerDay({ edition, pool, songs, genres, stationIds: stationIds as never, backupStations: ['Classic Rock 109'], seed });
    for (const g of b.segments) for (const t of g.plannedTracks ?? []) { const s = byId.get(t.src); total++; if ((s?.weight ?? 1) >= 3) fav++; if (s?.artist === 'VØNTAK') vont++; }
  }
  const share = fav / total;
  const listShare = songs.filter((t) => (t.weight ?? 1) >= 3).length / songs.length; // 33 of 224 = 14.7%
  console.log(`favourite share of plays ${(share * 100).toFixed(1)}% vs ${(listShare * 100).toFixed(1)}% of the list; VØNTAK ${((vont / total) * 100).toFixed(1)}% (list 8.9%)`);
  assert.ok(share > listShare * 1.4, 'weights have an effect');
});

test('missing inputs give a plain reason, never an invented day', () => {
  assert.equal(buildPlannerDay({ edition: null, pool, songs, genres, stationIds: stationIds as never, backupStations: [] }).ok, false);
  assert.match(buildPlannerDay({ edition, pool: null, songs, genres, stationIds: stationIds as never, backupStations: [] }).reason, /filler pool/);
  assert.match(buildPlannerDay({ edition, pool, songs: songs.slice(0, 5), genres, stationIds: stationIds as never, backupStations: [] }).reason, /library songs/);
});

test('dayKeyAt: before 05:00 Denver is still the previous broadcast day', () => {
  assert.equal(dayKeyAt(denverMs('2026-12-02', 3)), '2026-12-01');
  assert.equal(dayKeyAt(denverMs('2026-12-02', 6)), '2026-12-02');
});

test('segmentsAfter keeps order and starts at the cut point', () => {
  const b = build();
  const after = b.segments[40].endMs;
  const part = segmentsAfter(b, after);
  assert.ok(part.length > 0 && part[0].startMs >= after);
  for (let i = 1; i < part.length; i++) assert.equal(part[i].startMs, part[i - 1].endMs);
});
