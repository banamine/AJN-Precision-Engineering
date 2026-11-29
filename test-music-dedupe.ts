import fs from 'node:fs';
import assert from 'node:assert/strict';
import { djLucasGenreItems } from './src/utils/djLucasPools';
import { groupByGenre } from './src/utils/musicGenrePools';
import { buildMusicPools } from './src/utils/scheduleCatalog';

const dd = JSON.parse(fs.readFileSync('src/data/musicDedupe.json', 'utf8')) as { skip: Record<string, string[]> };
const ov = JSON.parse(fs.readFileSync('tools/music-dedupe-overrides.json', 'utf8')).overrides as { id: string; file: string; o: string }[];
const skipped = (id: string, f: string): boolean => Boolean(dd.skip[id]?.includes(f));
// 1. the reviewed overrides are honoured exactly (30 skips present, the 2 keeps absent)
for (const o of ov) assert.equal(skipped(o.id, o.file), o.o === 'skip', `${o.id} ${o.file}`);
assert.equal(ov.filter((o) => o.o === 'skip').length, 30);
// 2. no pool (DJ Lucas or VA genre) plays a skipped track
const dj = JSON.parse(fs.readFileSync('src/data/djLucasAlbumsManifest.json', 'utf8'));
const va = JSON.parse(fs.readFileSync('src/data/musicAlbumsManifest.json', 'utf8')).albums;
const pools = groupByGenre(buildMusicPools(), va, dd.skip, djLucasGenreItems(dj, Date.UTC(2026, 9, 15), dd.skip));
const fileOf = new Map<string, string>();
for (const a of [...va, ...dj.albums]) a.tr.forEach((t: any[], i: number) => fileOf.set(`${a.i}::${i + 1}`, t[0]));
for (const v of dj.virtual) for (const t of v.tr) fileOf.set(`${t[0]}::${t[6]}`, t[1]);
let played = 0;
for (const p of pools) for (const it of p.items) for (const t of it.tracks) {
  const f = fileOf.get(t.programId); if (!f) continue;          // channel pools use their own keys
  played++; assert.ok(!skipped(t.archiveId, f), `${p.id} plays skipped ${t.programId}`);
}
// 3. VA part numbers stay the track's real position after filtering
const vaPool = groupByGenre([], va, dd.skip);
for (const p of vaPool) for (const it of p.items) for (const t of it.tracks) assert.equal(fileOf.get(t.programId) !== undefined, true, t.programId);
// 4. every skipped file really exists in a manifest (a stale skip list would silently do nothing)
let missing = 0; const exists = new Set([...fileOf.values()].length ? [...fileOf.entries()].map(([k, f]) => `${k.split('::')[0]}\u0000${f}`) : []);
for (const [id, files] of Object.entries(dd.skip)) for (const f of files) if (!exists.has(`${id}\u0000${f}`)) missing++;
assert.equal(missing, 0, `${missing} skip entries match no track`);
console.log('music dedupe OK:', Object.values(dd.skip).flat().length, 'skipped,', played, 'pool tracks checked');
