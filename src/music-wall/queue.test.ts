import assert from 'node:assert/strict';
import { advance, buildOrder, filterTracks, genreCounts, shuffled } from './queue';
import { parseWallJson } from './data';
import type { WallTrack } from './types';

const mk = (id: string, genre: string, artist: string, title: string): WallTrack => ({ id, genre, artist, title, picks: [{ vid: 'abcdefghijk' }] });
const T = [mk('1', 'A', 'Duran Duran', 'Ordinary World'), mk('2', 'A', 'Queen', 'Radio Ga Ga'), mk('3', 'B', 'Kygo', 'Firestone'), mk('4', 'B', 'Queen', 'Another One')];
let n = 0; const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name); };

t('filter genre+query', () => { assert.deepEqual(filterTracks(T, 'B', 'queen').map((x) => x.id), ['4']); assert.equal(filterTracks(T, 'All', '').length, 4); });
t('genre counts', () => assert.deepEqual(genreCounts(T), [['A', 2], ['B', 2]]));
t('shuffle is a permutation', () => { const s = shuffled(['1', '2', '3', '4', '5']); assert.deepEqual([...s].sort(), ['1', '2', '3', '4', '5']); });
t('shuffle keeps first id first', () => assert.equal(buildOrder(['1', '2', '3', '4'], 'shuffle', Math.random, '3')[0], '3'));
t('in order keeps order', () => assert.deepEqual(buildOrder(['1', '2', '3'], 'order'), ['1', '2', '3']));
t('advance forward/back', () => { assert.equal(advance(['1', '2', '3'], '1', 1, 'order').id, '2'); assert.equal(advance(['1', '2', '3'], '2', -1, 'order').id, '1'); });
t('in-order wraps', () => assert.equal(advance(['1', '2', '3'], '3', 1, 'order').id, '1'));
t('shuffle wrap reshuffles without immediate repeat', () => { for (let k = 0; k < 50; k++) { const r = advance(['1', '2', '3', '4'], '4', 1, 'shuffle'); assert.notEqual(r.id, '4'); assert.equal(r.order.length, 4); } });
t('unknown current starts at first', () => assert.equal(advance(['1', '2'], 'zzz', 1, 'order').id, '1'));
t('empty order', () => assert.equal(advance([], null, 1, 'order').id, null));
t('parse drops bad rows, never invents', () => {
  const ok = { id: 'a', genre: 'G', artist: 'X', title: 'Y', picks: [{ vid: 'abcdefghijk' }] };
  const r = parseWallJson(JSON.stringify([ok, { ...ok, id: 'b', picks: [{ vid: 'short' }] }, ok]));
  assert.equal(r.tracks.length, 1); assert.equal(r.skipped, 2); assert.equal(r.error, null);
});
t('parse html is an explicit error', () => assert.ok(parseWallJson('<!doctype html><html>').error));
t('parse empty list is an explicit error', () => assert.ok(parseWallJson('[]').error));
console.log(`${n} tests, 0 fail`);
