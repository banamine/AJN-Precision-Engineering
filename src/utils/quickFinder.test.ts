import { test } from 'node:test';
import assert from 'node:assert/strict';
import songs from '../data/onAirSongs.json' with { type: 'json' };
import albums from '../data/musicAlbumsManifest.json' with { type: 'json' };
import concerts from '../data/concertPoolsManifest.json' with { type: 'json' };
import fm from '../data/fmBroadcastChannels.json' with { type: 'json' };
import { buildFinderIndex, finderSearch, finderSuggest, songFromFile } from './quickFinder.ts';

const idx = buildFinderIndex({ onAirSongs: songs as never, albums: (albums as never as { albums: never[] }).albums, concerts: (concerts as never as { pools: never[] }).pools, broadcasts: (fm as never as { broadcasts: never[] }).broadcasts });
test('songFromFile', () => { assert.deepEqual(songFromFile('01. Eagles - Hotel California.mp3'), { artist: 'Eagles', title: 'Hotel California' }); });
test('finds songs, artists, concerts, years, genres in one index', () => {
  console.log('# index size', idx.length);
  assert.ok(finderSearch(idx, 'hotel california').some((e) => e.kind === 'song'));
  assert.ok(finderSearch(idx, 'eagles', 'artist').length >= 1);
  assert.ok(finderSearch(idx, 'coltrane', 'concert').length >= 1);
  assert.ok(finderSearch(idx, '1963').some((e) => e.kind === 'concert' || e.kind === 'year'));
  assert.ok(finderSearch(idx, 'country', 'genre').length >= 1);
  assert.ok(finderSearch(idx, 'morgan wallen', 'song').length >= 1);
});
test('autofill suggests names that start with the typed text', () => {
  const s = finderSuggest(idx, 'cold'); console.log('# suggest', JSON.stringify(s)); assert.ok(s.some((x) => /^coldplay/i.test(x)));
  assert.deepEqual(finderSuggest(idx, 'a'), []);
});
test('empty query returns nothing', () => { assert.deepEqual(finderSearch(idx, '  '), []); });
