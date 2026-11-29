import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMusicPools, isSacredTrack, SACRED_GENRE } from './musicGenrePools.ts';

test('Russian Orthodox / Tallis Scholars files never sit in a normal genre or in All music', async () => {
  const pools = await loadMusicPools();
  const bad: string[] = [];
  for (const p of pools) if (p.label !== SACRED_GENRE) for (const it of p.items) for (const t of it.tracks) if (isSacredTrack(t)) bad.push(`${p.label}: ${t.title}`);
  assert.deepEqual(bad.slice(0, 5), [], `${bad.length} sacred tracks in normal pools`);
  const sacred = pools.find((p) => p.label === SACRED_GENRE);
  assert.ok(sacred, 'its own genre exists');
  const n = sacred!.items.reduce((a, i) => a + i.tracks.length, 0);
  console.log('# sacred tracks', n);
  assert.ok(n >= 26, 'the 26 files of the disguised Doja Cat item are all there');
  assert.ok(sacred!.items.every((i) => i.tracks.every((t) => isSacredTrack(t))), 'only sacred tracks in the sacred genre');
});
test('the Tallis-named item that is really dance music is filed as House & Dance', async () => {
  const pools = await loadMusicPools();
  const dance = pools.find((p) => p.label === 'House & Dance')!;
  assert.ok(dance.items.some((i) => i.id.startsWith('1a-tallis-scholars')), 'filed under House & Dance');
  const classical = pools.find((p) => p.label === 'Classical & Instrumental')!;
  assert.ok(!classical.items.some((i) => i.id.startsWith('1a-tallis-scholars')), 'not under Classical');
});
test('Pop & Hits has no Doja Cat item made of choral music', async () => {
  const pools = await loadMusicPools();
  const pop = pools.find((p) => p.label === 'Pop & Hits')!;
  assert.ok(!pop.items.some((i) => i.id.startsWith('doja-cat-paint-the-town-red') && i.tracks.length > 0), 'doja item holds no tracks in Pop');
});
