import assert from 'node:assert/strict';
import { publishDeckQueue, deckQueueFor, DECK_QUEUE_MAX } from './src/utils/deckQueue';
import { isArchiveMusicPlayback } from './src/utils/isArchiveMusicPlayback';
import fs from 'node:fs';
import { djLucasGenreItems } from './src/utils/djLucasPools';
import { groupByGenre } from './src/utils/musicGenrePools';
const m = JSON.parse(fs.readFileSync('src/data/djLucasAlbumsManifest.json', 'utf8')); const dd = JSON.parse(fs.readFileSync('src/data/musicDedupe.json', 'utf8')).skip;
const pool = groupByGenre([], [], dd, djLucasGenreItems(m, Date.UTC(2026, 10, 28), dd)).find((p) => p.label === 'Love & Romance')!;
const tracks = pool.items.flatMap((i) => i.tracks);
assert.ok(tracks.every((t) => isArchiveMusicPlayback('audio', t.channelId)), 'DJ pool songs must count as archive music (Up Next panel)');
assert.equal(deckQueueFor(tracks[0].programId), null, 'nothing published yet: other playback is untouched');
publishDeckQueue(tracks.slice(5, 5 + 100));
const q = deckQueueFor(tracks[5].programId)!;
assert.equal(q.length, DECK_QUEUE_MAX); assert.equal(q[0].id, tracks[5].programId); assert.equal(q[1].id, tracks[6].programId);
assert.ok(q[1].archivePath.startsWith('/download/') && q[1].mediaUrl === q[1].archivePath && q[1].mediaType === 'audio');
assert.equal(deckQueueFor(tracks[0].programId), null, 'a song that is not in the list falls back to the server lookup');
assert.equal(deckQueueFor('radio:ajn-alex-jones-show'), null);
console.log('deck queue OK');
{
  const { deckStep, publishDeckQueue: pub } = await import('./src/utils/deckQueue.ts');
  const mk = (n: string) => ({ programId: n, title: n, subtitle: '', channelId: 'music-x', guideId: 'g', src: `/download/${n}.mp3`, durationSeconds: 100 } as any);
  pub([mk('a::1'), mk('b::1'), mk('c::1')]);
  assert.equal(deckStep('a::1', 1)!.id, 'b::1');
  assert.equal(deckStep('c::1', 1)!.id, 'a::1', 'wraps inside the pool');
  assert.equal(deckStep('zzz', 1), null, 'unknown song: no step (dock does nothing, never a station)');
  assert.equal(deckStep('b::1', -1), null);
  console.log('deck step OK');
}
