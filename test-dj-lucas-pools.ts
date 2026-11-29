import fs from 'node:fs';
import assert from 'node:assert/strict';
import { djLucasGenreItems, DJ_LUCAS_CHUNK, denverMonth } from './src/utils/djLucasPools';
import { groupByGenre } from './src/utils/musicGenrePools';
import { buildMusicPools } from './src/utils/scheduleCatalog';
import { cleanArchiveMusicFilename } from './src/utils/archiveMusicTitle';
import { slotAt, clockEligible, poolTrackCount } from './src/utils/roundRobinSchedule';

const m = JSON.parse(fs.readFileSync('src/data/djLucasAlbumsManifest.json', 'utf8'));
const va = JSON.parse(fs.readFileSync('src/data/musicAlbumsManifest.json', 'utf8')).albums;
const dd = JSON.parse(fs.readFileSync('src/data/musicDedupe.json', 'utf8')).skip as Record<string, string[]>;
const oct = Date.UTC(2026, 9, 15, 18), nov = Date.UTC(2026, 10, 28, 18);
const build = (now: number) => groupByGenre(buildMusicPools(), va, dd, djLucasGenreItems(m, now, dd));
const pOct = build(oct), pNov = build(nov);

// one pipeline: no DJ Lucas pools, no DWs albums; the songs sit inside the normal genres
for (const p of pNov) assert.ok(!/dj lucas|dws/i.test(p.label), p.label);
const items = djLucasGenreItems(m, nov, dd); assert.ok(items.length > 100);
for (const { item } of items) assert.ok(!/dws/i.test(item.id) || item.id.startsWith('dl80-dws'), item.id);   // DWs rows are only a source; no "DWs" pool or label
assert.ok(pNov.find((p) => p.label === 'House & Dance')!.items.length > 30);

// Halloween: only in October, in Holiday & Seasonal, never in All music
const hol = (ps: any[]) => ps.find((p) => p.label === 'Holiday & Seasonal')!.items.length;
assert.ok(hol(pOct) > hol(pNov), 'Halloween albums join Holiday & Seasonal in October only');
const allOct = pOct.find((p) => p.id === 'music-all')!;
const holOct = pOct.find((p) => p.label === 'Holiday & Seasonal')!.items.filter((it) => !pNov.find((p) => p.label === 'Holiday & Seasonal')!.items.some((x) => x.id === it.id));
for (const it of holOct) assert.ok(!allOct.items.includes(it), 'Halloween stays out of All music');
for (const p of pNov) assert.equal(JSON.stringify(p), JSON.stringify(build(nov).find((x) => x.id === p.id)), 'deterministic');

// flags: no intro/outro anywhere; chunk size; keys unique in each pool; same channel-id scheme as every other album
const flagOf = new Map<string, string>();
for (const a of m.albums) a.tr.forEach((t: any[], i: number) => flagOf.set(`${a.i}::${i + 1}`, t[4] ?? ''));
for (const v of m.virtual) for (const t of v.tr) flagOf.set(`${t[0]}::${t[6]}`, t[5] ?? '');
for (const { item } of items) {
  assert.ok(item.tracks.length <= DJ_LUCAS_CHUNK);
  for (const t of item.tracks) {
    const f = flagOf.get(t.programId); assert.notEqual(f, undefined, t.programId);
    assert.ok(!f!.includes('x'), `${t.programId} flagged ${f}`);
    assert.ok(/^music-pool-/.test(t.channelId), t.channelId);
    assert.ok(t.src.startsWith('/download/') && !/%25[0-9A-F]{2}/.test(t.src), t.src);
    assert.equal(t.programId, `${t.archiveId}::${t.partNo}`);
    assert.ok(!/^\d{1,3}[.)]\s/.test(t.title) && !/\+\+\+/.test(t.title), t.title);
    const c = cleanArchiveMusicFilename(t.title); assert.ok(!/\+\+\+|%[0-9A-F]{2}/.test(c.title));
  }
}
for (const p of pNov) { const ids = p.items.flatMap((i) => i.tracks.map((t) => t.programId)); assert.equal(new Set(ids).size, ids.length, `dup keys in ${p.id}`); }
for (const p of pNov) { if (!clockEligible(p)) continue; const a = slotAt(p, nov), b = slotAt(p, nov); assert.equal(a?.track.programId, b?.track.programId); }
assert.ok(denverMonth(Date.UTC(2026, 10, 1, 3)) === 10, 'Nov 1 03:00 UTC is still Oct 31 in Denver');
console.log('DJ Lucas genre items OK', pNov.map((p) => `${p.label}:${poolTrackCount(p)}${clockEligible(p) ? ' clock' : ''}`).join(' | '));
