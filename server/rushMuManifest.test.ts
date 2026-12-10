// Morning Update manifest rule. Run: npx tsx server/rushMuManifest.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveRushItem, setRushFetchForTests, setRushMuManifestForTests, rushStats } from './rush';

const ID = 'rush-limbaugh-radio-show-morning-update-2012-12-10';
const noNet = (async () => { throw new Error('network must not be used'); }) as unknown as typeof fetch;

test('manifest entry plays its exact file with zero Archive calls', async () => {
  setRushFetchForTests(noNet);
  setRushMuManifestForTests({ schemaVersion: 1, builtAt: 'T', items: { [ID]: { file: 'Rush Limbaugh - Dec 10 2012 - Morning Update.ia.mp4', kind: 'ia', durationSeconds: 91.2, size: 5_000_000, format: 'h.264 IA' } } });
  const r: any = await resolveRushItem(ID, 'morning-update');
  assert.equal(r.source, 'manifest'); assert.equal(r.kind, 'video'); assert.equal(rushStats.archiveCalls, 0);
  assert.match(r.tracks[0].mediaUrl, /^\/api\/archive\/proxy\?path=/);
  assert.match(decodeURIComponent(r.tracks[0].archivePath), /Dec 10 2012 - Morning Update\.ia\.mp4$/);
  assert.equal(r.tracks[0].durationSeconds, 91.2);
});

test('id not in a non-empty manifest is unavailable with the recorded reason, no network', async () => {
  setRushFetchForTests(noNet);
  setRushMuManifestForTests({ schemaVersion: 1, items: { other: { file: 'a.ia.mp4', kind: 'ia', durationSeconds: 90 } }, rejected: { [ID]: 'no media files in the item' } });
  const r: any = await resolveRushItem(ID, 'morning-update');
  assert.equal(r.unavailable.reason, 'no media files in the item'); assert.equal(rushStats.archiveCalls, 0);
  const r2: any = await resolveRushItem('rush-limbaugh-radio-show-morning-update-2013-01-01', 'morning-update');
  assert.match(r2.unavailable.reason, /Not eligible/);
});

test('empty manifest keeps the metadata rule (IA derivative found from live metadata)', async () => {
  setRushFetchForTests((async () => new Response(JSON.stringify({ files: [{ name: 'x - Morning Update.ia.mp4', format: 'h.264 IA', length: '90.5', size: '123', source: 'derivative' }] }))) as unknown as typeof fetch);
  setRushMuManifestForTests();
  const r: any = await resolveRushItem(ID, 'morning-update');
  assert.equal(r.kind, 'video'); assert.equal(r.source, 'archive'); assert.equal(r.tracks[0].durationSeconds, 90.5);
});

import { morningUpdateFilesFromMetadata } from './rush';
const meta = (name: string) => ({ files: [{ name, format: 'MPEG4', source: 'original', length: '92', size: '9000000' }] });
test('no .ia.mp4 -> the original MP4 plays; the ia derivative wins when both exist', () => {
  const id = 'rush-limbaugh-radio-show-morning-update-2014-03-03';
  const m = meta('Rush Limbaugh - Mar 03 2014 - Morning Update.mp4');
  assert.equal(morningUpdateFilesFromMetadata(m, id).length, 1);
  assert.equal(morningUpdateFilesFromMetadata(m, id)[0].file, 'Rush Limbaugh - Mar 03 2014 - Morning Update.mp4');
  const both = { files: [...m.files, { name: 'Rush Limbaugh - Mar 03 2014 - Morning Update.ia.mp4', format: 'h.264 IA', source: 'derivative', length: '92', size: '3000000' }] };
  assert.match(morningUpdateFilesFromMetadata(both, id)[0].file, /\.ia\.mp4$/);
  assert.equal(morningUpdateFilesFromMetadata({ files: [] }, id).length, 0, 'no mp4 at all stays unavailable');
});
