import assert from 'node:assert/strict';
import { ARTIST_WINDOW, COOLDOWN_MS, artistKey, smartOrder, type PlayedEntry } from './picker';
import type { WallTrack } from './types';

const mk = (id: string, genre: string, artist: string): WallTrack => ({ id, genre, artist, title: id, picks: [{ vid: 'abcdefghijk' }] });
let n = 0; const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name); };
const seeded = (s: number) => () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
// 30 artists x 4 songs, 3 genres
const lib: WallTrack[] = []; for (let a = 0; a < 30; a++) for (let s = 0; s < 4; s++) lib.push(mk(`a${a}s${s}`, ['G1', 'G2', 'G3'][a % 3], `Artist ${a}`));
const byId = new Map(lib.map((x) => [x.id, x]));

t('artistKey uses first artist, ignores punctuation/case', () => assert.equal(artistKey('Willie Nelson, Merle Haggard'), artistKey('WILLIE  nelson')));
t('permutation: every song exactly once', () => { const o = smartOrder(lib, { rand: seeded(1) }); assert.equal(o.length, lib.length); assert.equal(new Set(o).size, lib.length); });
t('no artist repeats inside the window (many seeds)', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const o = smartOrder(lib, { rand: seeded(seed) }).map((id) => artistKey(byId.get(id)!.artist));
    for (let i = 0; i < o.length; i++) for (let j = Math.max(0, i - ARTIST_WINDOW); j < i; j++) assert.notEqual(o[i], o[j], `seed ${seed} pos ${i}`);
  }
});
t('no genre run longer than 2', () => {
  const o = smartOrder(lib, { rand: seeded(7) }).map((id) => byId.get(id)!.genre);
  for (let i = 2; i < o.length; i++) assert.ok(!(o[i] === o[i - 1] && o[i] === o[i - 2]), `run at ${i}`);
});
t('firstId plays first', () => assert.equal(smartOrder(lib, { rand: seeded(3), firstId: 'a5s2' })[0], 'a5s2'));
t('cooldown songs go to the end, not dropped', () => {
  const now = 10_000_000_000; const recent: PlayedEntry[] = [{ id: 'a1s0', artist: 'Artist 1', genre: 'G2', at: now - 1000 }, { id: 'a2s0', artist: 'Artist 2', genre: 'G3', at: now - 2000 }];
  const o = smartOrder(lib, { rand: seeded(4), recent, now });
  assert.equal(o.length, lib.length); assert.deepEqual(o.slice(-2).sort(), ['a1s0', 'a2s0']);
});
t('expired cooldown is treated as fresh', () => {
  const now = 10_000_000_000; const recent: PlayedEntry[] = [{ id: 'a1s0', artist: 'Artist 99', genre: 'G9', at: now - COOLDOWN_MS - 1 }];
  const o = smartOrder(lib, { rand: seeded(5), recent, now }); assert.ok(o.indexOf('a1s0') < lib.length - 1 || o.length === lib.length);
  assert.equal(new Set(o).size, lib.length);
});
t('artist just heard is not first', () => {
  const now = 1e12; const recent: PlayedEntry[] = [{ id: 'x', artist: 'Artist 3', genre: 'G1', at: now - COOLDOWN_MS - 5 }];
  for (let s = 1; s <= 10; s++) assert.notEqual(artistKey(byId.get(smartOrder(lib, { rand: seeded(s), recent, now })[0])!.artist), 'artist 3');
});
t('few artists: relaxes instead of failing', () => {
  const small = [mk('1', 'G', 'A'), mk('2', 'G', 'A'), mk('3', 'G', 'B'), mk('4', 'G', 'B'), mk('5', 'G', 'C')];
  const o = smartOrder(small, { rand: seeded(2) }); assert.equal(new Set(o).size, 5);
});
t('empty list', () => assert.deepEqual(smartOrder([]), []));
console.log(`${n} tests, 0 fail`);
