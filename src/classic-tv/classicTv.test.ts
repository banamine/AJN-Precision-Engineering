import assert from 'node:assert/strict';
import { parseTcJson } from './data';
import { recordEpisode, showByShowOrder, startEpisodeId, startShow, EMPTY_PROGRESS } from './order';

let n = 0; const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name); };
const v = (i: number) => `vid${String(i).padStart(8, '0')}`;   // 11 chars
const ep = (i: number, extra: Record<string, unknown> = {}) => ({ vid: v(i), title: `Episode ${i}`, dur: 1500, ...extra });
const GOOD = JSON.stringify({ built: '2026-12-05', shows: [
  { show: 'The Lucy Show', seasons: [{ season: 2, episodes: [ep(3), ep(4)] }, { season: 1, episodes: [ep(1), ep(2)] }] },
  { show: 'Bonanza', seasons: [{ season: null, episodes: [ep(5)] }] },
] });

t('parse: shows sorted by title, seasons by number, episodes keep playlist order', () => {
  const r = parseTcJson(GOOD);
  assert.equal(r.error, null);
  assert.deepEqual(r.shows.map((s) => s.title), ['Bonanza', 'The Lucy Show']);
  assert.deepEqual(r.shows[1].seasons.map((s) => s.label), ['Season 1', 'Season 2']);
  assert.deepEqual(r.shows[1].episodes.map((e) => e.title), ['Episode 1', 'Episode 2', 'Episode 3', 'Episode 4']);
  assert.equal(r.shows[0].seasons[0].label, 'Episodes');
  assert.equal(r.built, '2026-12-05');
});
t('parse: episode numbers count within the season', () => {
  const e = parseTcJson(GOOD).shows[1].episodes;
  assert.deepEqual(e.map((x) => [x.seasonLabel, x.n, x.seasonSize]), [['Season 1', 1, 2], ['Season 1', 2, 2], ['Season 2', 1, 2], ['Season 2', 2, 2]]);
});
t('parse: bad id, duplicate, empty title and embed_verified=false are dropped and counted', () => {
  const r = parseTcJson(JSON.stringify({ shows: [{ show: 'X', seasons: [{ season: 1, episodes: [ep(1), ep(1), { vid: 'short', title: 'bad id' }, { vid: v(2), title: '  ' }, ep(3, { embed_verified: false }), ep(4)] }] }] }));
  assert.equal(r.shows[0].episodes.length, 2);
  assert.equal(r.skipped, 4);
});
t('parse: same show in two places is merged; a duplicate video is kept once', () => {
  const r = parseTcJson(JSON.stringify({ shows: [{ show: 'Roy Rogers', seasons: [{ season: 1, episodes: [ep(1)] }] }, { show: 'roy rogers', seasons: [{ season: 1, episodes: [ep(1), ep(2)] }] }] }));
  assert.equal(r.shows.length, 1);
  assert.equal(r.shows[0].episodes.length, 2);
});
t('parse: a show with no playable episodes is left out', () => {
  const r = parseTcJson(JSON.stringify({ shows: [{ show: 'Empty', seasons: [{ season: 1, episodes: [ep(1, { embed_verified: false })] }] }, { show: 'Ok', seasons: [{ season: 1, episodes: [ep(2)] }] }] }));
  assert.deepEqual(r.shows.map((s) => s.title), ['Ok']);
});
t('parse: explicit errors, never made-up episodes', () => {
  assert.match(parseTcJson('<html>').error ?? '', /not valid JSON/);
  assert.match(parseTcJson('[]').error ?? '', /must look like/);
  assert.match(parseTcJson('{"shows": []}').error ?? '', /no playable episodes/);
  assert.equal(parseTcJson('{"shows": []}').shows.length, 0);
});
t('order: show by show, season by season', () => {
  const r = parseTcJson(GOOD);
  assert.deepEqual(showByShowOrder(r.shows), [v(5), v(1), v(2), v(3), v(4)]);
});
t('progress: picking a show resumes where it was, else starts at its first episode', () => {
  const r = parseTcJson(GOOD); const lucy = r.shows[1];
  assert.equal(startEpisodeId(lucy, EMPTY_PROGRESS), v(1));
  const p = recordEpisode(EMPTY_PROGRESS, lucy.id, v(3));
  assert.equal(startEpisodeId(lucy, p), v(3));
  assert.equal(startEpisodeId(lucy, { last: lucy.id, byShow: { [lucy.id]: 'gone0000000' } }), v(1));   // remembered episode no longer in the list
});
t('progress: Start goes to the last show watched, else the first show', () => {
  const r = parseTcJson(GOOD);
  assert.equal(startShow(r.shows, EMPTY_PROGRESS)?.title, 'Bonanza');
  assert.equal(startShow(r.shows, recordEpisode(EMPTY_PROGRESS, r.shows[1].id, v(2)))?.title, 'The Lucy Show');
  assert.equal(startShow([], EMPTY_PROGRESS), undefined);
});
t('parse: source keeps same-titled shows from different channels apart; missing source = Other', () => {
  const r = parseTcJson(JSON.stringify({ shows: [{ show: 'Docs', source: 'A', seasons: [{ season: null, episodes: [ep(1)] }] }, { show: 'Docs', source: 'B', seasons: [{ season: null, episodes: [ep(2)] }] }, { show: 'Old', seasons: [{ season: null, episodes: [ep(3)] }] }] }));
  assert.equal(r.shows.length, 3);
  assert.deepEqual(r.shows.map((x) => x.source).sort(), ['A', 'B', 'Other']);
});
console.log(`${n} classic tv tests passed`);
