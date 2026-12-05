import assert from 'node:assert/strict';
import test from 'node:test';
import { areaPanel, availableAreas, isAreaType, type AreaInputs } from './aroundTheApp';

const H = 'https://archive.alexjoneslive.com/rss';
const f = (file: string, mediaType = 'audio') => ({ id: file, url: `${H}/${file}`, mediaType, title: '' });
const base: AreaInputs = {
  todayIso: '2026-12-02', turn: 0,
  ajnAudio: [f('20261201_Tue_Alex.mp3'), f('20261202_Wed_Alex-Hr1.mp3'), f('20261202_Wed_Alex-Hr2.mp3'), f('20261202_Wed_Alex-Hr3.mp3'), f('20261202_Wed_Alex-Hr3.m4v', 'video'), f('20261399_Fri_Alex-Hr1.mp3'), f('20261201_Tue_WarRoom-Hr3.mp3')],
  newEpisodes: [{ showName: 'Red Eye Radio', title: '12-02-26 Part One', publishedMs: Date.UTC(2026, 11, 2, 6, 0) }, { showName: 'Kuhner Report', title: 'Ep 9', publishedMs: Date.UTC(2026, 11, 2, 13, 0) }],
  stations: ['Classic Rock 109', 'Classic Hits 109'], liveStation: 'Classic Rock 109', liveNow: { artist: 'Queen', title: 'Tie Your Mother Down' }, liveRecent: [{ artist: 'AC/DC', title: 'Thunderstruck' }],
  albums: Array.from({ length: 10 }, (_, k) => ({ t: `Album ${k}`, g: k % 2 ? 'rock' : undefined, n: 8 + k })),
};

test('Fresh on AJN: newest air day first, newest hour first, video / bad dates / duplicates left out, today marked', () => {
  const p = areaPanel('Fresh on AJN', base)!;
  assert.deepEqual(p.items.map((x) => x.head), ['Alex Jones · hour 3', 'Alex Jones · hour 2', 'Alex Jones · hour 1', 'War Room · hour 3', 'Alex Jones · full show']);
  assert.match(p.items[0].sub!, /Wed, Dec 2 · today/);
  assert.doesNotMatch(p.items[3].sub!, /today/); assert.doesNotMatch(p.items[4].sub!, /today/);
});
test('New in Podcasts: newest first, Denver time shown', () => {
  const p = areaPanel('New in Podcasts', base)!;
  assert.equal(p.items[0].head, 'Kuhner Report');
  assert.match(p.items[0].sub!, /Ep 9 · Wed 6:00 AM/);   // 13:00 UTC = 06:00 MST
});
test('On the radio: the playing station shows its real song, the other only says it is a live stream', () => {
  const p = areaPanel('On the radio', base)!;
  assert.deepEqual(p.items.map((x) => [x.head, x.sub]), [['Classic Rock 109', 'Live now · Queen – Tie Your Mother Down'], ['Classic Hits 109', 'Live stream'], ['Just played', 'AC/DC – Thunderstruck']]);
  const q = areaPanel('On the radio', { ...base, liveStation: null, liveNow: null, liveRecent: [] })!;
  assert.deepEqual(q.items.map((x) => x.sub), ['Live stream', 'Live stream']);
});
test('Music library: four albums, a different four on the next turn, wraps, never invents', () => {
  const a = areaPanel('Music library', base)!, b = areaPanel('Music library', { ...base, turn: 1 })!;
  assert.equal(a.items.length, 4); assert.notDeepEqual(a.items, b.items);
  assert.equal(a.items[0].head, 'Album 0'); assert.equal(a.items[0].sub, '8 tracks'); assert.equal(a.items[1].sub, 'rock · 9 tracks');
  assert.equal(areaPanel('Music library', { ...base, turn: 3 })!.items[0].head, 'Album 2');   // 3 * 4 = 12 -> 12 % 10
  assert.equal(areaPanel('Music library', { ...base, albums: [{ t: 'Only', n: 3 }] })!.items.length, 1);
});
test('a panel with no real data is not available', () => {
  const none: AreaInputs = { ...base, ajnAudio: [], newEpisodes: [], stations: [], albums: [] };
  assert.deepEqual(availableAreas(none), []);
  assert.deepEqual(availableAreas(base), ['Fresh on AJN', 'New in Podcasts', 'On the radio', 'Music library']);
  assert.deepEqual(availableAreas({ ...base, ajnAudio: [f('20261202_Wed_Alex-Hr1.m4v', 'video')] }), ['New in Podcasts', 'On the radio', 'Music library']);
  assert.ok(isAreaType('On the radio')); assert.ok(!isAreaType('Weather'));
});
