import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildArchiveProxyUrl } from '../utils/archivePlayback';
import { airedLabel, archiveFileOf, lookupOtrEpisode, type OtrCatalog } from './otrEpisodeInfo';

const ITEM = 'cbsrmt-74-02-08-33-conspiracy-to-defraud';
const file = JSON.parse(readFileSync('public/data/cbsrmt-episodes.json', 'utf8')) as OtrCatalog & { schemaVersion: number };
const catalog: OtrCatalog = { series: file.series, archiveIdentifier: file.archiveIdentifier, episodes: file.episodes };
const enc = (name: string): string => `/download/${ITEM}/${encodeURIComponent(name)}`;

// The shipped file: all 1,399 episodes, numbered 1..1399, every one with a description.
assert.equal(file.schemaVersion, 1);
assert.equal(catalog.archiveIdentifier, ITEM);
const rows = Object.values(catalog.episodes);
assert.equal(rows.length, 1399);
assert.deepEqual(rows.map((r) => r[0]).sort((a, b) => a - b), Array.from({ length: 1399 }, (_, i) => i + 1));
assert.ok(rows.every((r) => r[6].length > 20), 'every episode has a description');
assert.ok(!rows.some((r) => /â€|Ã/.test(r.join(' '))), 'no garbled text');

// Every CBSRMT file in the app's own Archive snapshot is described (the On-Air filler plays these files).
const snap = readFileSync('src/data/audioItemSnapshot.json', 'utf8');
const snapFiles = (JSON.parse(snap) as Record<string, unknown>);
const findItem = (o: unknown): { files: { file: string }[] } | null => {
  if (!o || typeof o !== 'object') return null;
  const rec = o as Record<string, unknown>;
  if (rec[ITEM]) return rec[ITEM] as { files: { file: string }[] };
  for (const v of Object.values(rec)) { const r = findItem(v); if (r) return r; }
  return null;
};
const appFiles = findItem(snapFiles)?.files.map((f) => f.file).filter((f) => f.endsWith('.mp3')) ?? [];
assert.equal(appFiles.length, 1399);
for (const f of appFiles) assert.ok(catalog.episodes[f], `no description for ${f}`);

// Lookup from the On-Air source (proxy URL), encoded or not.
const first = 'CBSRMT 74-01-06 (1) The Old Ones Are Hard to Kill.mp3';
const ep1 = lookupOtrEpisode(catalog, buildArchiveProxyUrl(enc(first)));
assert.equal(ep1?.number, 1);
assert.equal(ep1?.title, 'The Old Ones Are Hard to Kill');
assert.equal(ep1?.aired, '1974-01-06');
assert.equal(lookupOtrEpisode(catalog, buildArchiveProxyUrl(`/download/${ITEM}/${first}`))?.number, 1);
assert.equal(lookupOtrEpisode(catalog, enc(first))?.number, 1);

// The two files whose names carry the wrong number resolve to the real episode.
assert.equal(lookupOtrEpisode(catalog, buildArchiveProxyUrl(enc("CBSRMT 76-12-16 (556) The Doctor's Evidence.mp3")))?.number, 566);
assert.equal(lookupOtrEpisode(catalog, buildArchiveProxyUrl(enc('CBSRMT 82-08-24 (1364) Funeral Without A Corpse.mp3')))?.number, 1363);
// File name differs from the title: the card shows the catalog title.
assert.equal(lookupOtrEpisode(catalog, buildArchiveProxyUrl(enc('CBSRMT 74-02-13 (37) Dig Me Deeply.mp3')))?.title, 'Dig Me Deadly');

// Not ours: other items, other shows, non-Archive sources, nothing.
assert.equal(lookupOtrEpisode(catalog, buildArchiveProxyUrl(`/download/some-other-item/${encodeURIComponent(first)}`)), null);
assert.equal(lookupOtrEpisode(catalog, buildArchiveProxyUrl(`/download/${ITEM}/nope.mp3`)), null);
assert.equal(lookupOtrEpisode(catalog, 'https://example.com/a.mp3'), null);
assert.equal(lookupOtrEpisode(catalog, undefined), null);
assert.equal(lookupOtrEpisode(null, buildArchiveProxyUrl(enc(first))), null);
assert.deepEqual(archiveFileOf(buildArchiveProxyUrl(enc(first))), { identifier: ITEM, file: first });

assert.equal(airedLabel('1974-12-10'), 'December 10, 1974');
assert.equal(airedLabel('bad'), 'bad');

console.log('otrEpisodeInfo: ok');
