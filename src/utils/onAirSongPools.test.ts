import { test } from 'node:test';
import assert from 'node:assert/strict';
import songs from '../data/onAirSongs.json' with { type: 'json' };
import { onAirSongGenreItems, normalGenreFor, type OnAirSongRow } from './onAirSongPools.ts';

const rows = songs as unknown as OnAirSongRow[];
test('every On Air song lands in exactly one normal-side genre item', () => {
  const items = onAirSongGenreItems(rows);
  const keys = items.flatMap((i) => i.item.tracks.map((t) => t.programId));
  assert.equal(keys.length, rows.length);
  assert.equal(new Set(keys).size, rows.length);
  const by = new Map<string, number>(); for (const i of items) by.set(i.genre, (by.get(i.genre) ?? 0) + i.item.tracks.length);
  console.log('# genres', JSON.stringify([...by]));
  assert.ok((by.get('Pop & Hits') ?? 0) > 50 && (by.get('Country & Folk') ?? 0) === 6 + 6);
  assert.ok(items.every((i) => i.item.tracks.every((t) => t.src.startsWith('/download/') && (t.durationSeconds ?? 0) > 30)));
});
test('artist rules', () => { assert.equal(normalGenreFor({ artist: 'Morgan Wallen', genre: 'country' }), 'Country & Folk'); assert.equal(normalGenreFor({ artist: 'VØNTAK', genre: 'originals' }), 'More Music'); });
