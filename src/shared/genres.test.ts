import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLASSIC_TV_GENRES, genreOfTitle, UNSORTED } from './genres';
import { filterShows, genreCounts, sourceCounts, NO_DRAWER_FILTER } from '../classic-tv/drawerFilter';
import drawers from '../data/showDrawers.json';
import type { TcShow } from '../classic-tv/types';
let n = 0; const t = (name: string, fn: () => void) => { fn(); n++; };

const raw = JSON.parse(readFileSync('public/tc_classics.json', 'utf8')) as { shows: Array<{ show: string; source: string }> };
const shows = raw.shows.map((s, i) => ({ id: `${s.source}--${s.show}#${i}`, title: s.show, source: s.source, seasons: [], episodes: [] })) as TcShow[];

t('every show in tc_classics.json has a genre from the list', () => {
  const missing = raw.shows.filter((s) => !CLASSIC_TV_GENRES.includes(genreOfTitle(s.show))).map((s) => s.show);
  assert.deepEqual(missing, []);
});
t('every genre on the Shows page TV Classics channel is in the shared list (no drift)', () => {
  const ch = (drawers as { channels: Array<{ id: string; pills: string[] }> }).channels.find((c) => c.id === 'ch101');
  assert.ok(ch); for (const p of ch!.pills) assert.ok(CLASSIC_TV_GENRES.includes(p), `missing ${p}`);
});
t('an unknown title is Other, never a crash', () => assert.equal(genreOfTitle('Not A Show 12345'), UNSORTED));
t('no genre button is empty and the genre counts add up to All', () => {
  const c = genreCounts(shows, 'All', CLASSIC_TV_GENRES); assert.equal(c[0][0], 'All'); assert.equal(c[0][1], shows.length);
  assert.equal(c.slice(1).reduce((a, [, k]) => a + k, 0), shows.length); assert.ok(c.every(([, k]) => k > 0));
});
t('genre + source filters combine; counts follow the other filter', () => {
  const w = filterShows(shows, { ...NO_DRAWER_FILTER, genre: 'Westerns' }); assert.ok(w.length > 5 && w.every((s) => genreOfTitle(s.title) === 'Westerns'));
  const src = shows[0].source; const both = filterShows(shows, { genre: 'Westerns', source: src, query: '' });
  assert.ok(both.every((s) => s.source === src && genreOfTitle(s.title) === 'Westerns'));
  assert.equal(sourceCounts(shows, 'Westerns')[0][1], w.length);
});
t('search looks through ALL shows and ignores genre and source', () => {
  const r = filterShows(shows, { genre: 'Sci-Fi', source: 'UFOTV', query: 'lucy' }); assert.ok(r.length >= 1 && r.every((s) => /lucy/i.test(s.title)));
  assert.equal(filterShows(shows, { ...NO_DRAWER_FILTER, query: '   ' }).length, shows.length);
});
t('the list is A to Z', () => { const r = filterShows(shows, NO_DRAWER_FILTER).map((x) => x.title); const sorted = [...r].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })); assert.deepEqual(r, sorted); });
console.log(`${n} tests, 0 fail`);
