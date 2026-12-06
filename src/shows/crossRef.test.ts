import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { archiveInfo, countText, CROSS_LINKS, linkForArchive, linkForClassic, readShowParam, showHash } from './crossRef';
import { parseTcJson } from '../classic-tv/data';

let n = 0; const ok = (name: string, f: () => void) => { f(); n++; console.log('ok  ', name); };

ok('14 approved links, Dragnet and Gang Busters not among them', () => {
  assert.equal(CROSS_LINKS.length, 14);
  assert.ok(!CROSS_LINKS.some((l) => /dragnet|gang busters/i.test(l.classicShow)));
});
ok('every Archive id in the list exists on the Shows page', () => {
  for (const l of CROSS_LINKS) for (const id of l.archiveIds) assert.ok(archiveInfo(id), `missing Archive show ${id}`);
});
ok('no Archive show is claimed by two Classic TV shows', () => {
  const seen = new Set<string>(); for (const l of CROSS_LINKS) for (const id of l.archiveIds) { assert.ok(!seen.has(id), id); seen.add(id); }
});
ok('lookups work both ways', () => {
  const l = linkForClassic('classic-tv-channel--dick-tracy'); assert.ok(l); assert.equal(linkForArchive('dick-tracy')?.classicId, l!.classicId);
  assert.equal(linkForClassic('classic-tv-channel--dragnet'), undefined);
});
ok('count text is real or empty', () => {
  assert.equal(countText(1), '1 episode'); assert.equal(countText(1070), '1,070 episodes'); assert.equal(countText(null), ''); assert.equal(countText(undefined), '');
});
ok('?show= round trip', () => {
  const h = showHash('classic-tv', 'a--b'); assert.equal(h, '#classic-tv?show=a--b'); assert.equal(readShowParam(h), 'a--b');
  assert.equal(readShowParam('#classic-tv'), null); assert.equal(readShowParam('#shows?show='), null);
});
ok('every Classic TV show in the list exists in public/tc_classics.json (when the file is there)', () => {
  const f = 'public/tc_classics.json'; if (!existsSync(f)) { console.log('     (file not present, skipped)'); return; }
  const ids = new Set(parseTcJson(readFileSync(f, 'utf8')).shows.map((s) => s.id));
  for (const l of CROSS_LINKS) assert.ok(ids.has(l.classicId), `Classic TV has no show ${l.classicId}`);
});
console.log(`${n} tests, 0 fail`);
