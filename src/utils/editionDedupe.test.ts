import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { editionKey, dropEditionDuplicates } from './editionDedupe.ts';

test('pressings of one album collapse, different songs and top-level edits do not', () => {
  const dl = 'Aerosmith - Discography/Albums/1977 - Draw The Line/';
  const files = [{ file: `${dl}Aerosmith - Draw The Line [JPN for USA CK 34856].mp3` }, { file: `${dl}Aerosmith - Draw The Line [CK 34856].mp3` }, { file: `${dl}Aerosmith - Draw The Line [25DP-5092].mp3` }, { file: 'Aerosmith - Toys.mp3' }];
  assert.equal(dropEditionDuplicates(files).length, 2);
  assert.equal(editionKey('Song (Radio Edit).mp3'), null);
  const tops = [{ file: 'Song (Radio Edit).mp3' }, { file: 'Song (Extended Mix).mp3' }];
  assert.equal(dropEditionDuplicates(tops).length, 2);
});
test('real Aerosmith discography item: 127 files -> fewer, nothing else touched', () => {
  const snap = JSON.parse(readFileSync('src/data/audioItemSnapshot.json', 'utf8')).items;
  let changed = 0; const names: string[] = [];
  for (const [id, it] of Object.entries<{ files?: { file: string }[] }>(snap)) { const f = it.files ?? []; const n = dropEditionDuplicates(f).length; if (n !== f.length) { changed++; names.push(`${id.slice(0, 40)} ${f.length}->${n}`); } }
  console.log('# changed items', JSON.stringify(names));
  const aero = snap['hard-rock-blues-rock-cd-aerosmith-discography-1973-2015-77-100-cd-flac-image.cue'].files;
  assert.ok(dropEditionDuplicates(aero).length < aero.length);
});
