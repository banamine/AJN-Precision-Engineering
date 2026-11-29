/* Builds src/data/djLucasAlbumsManifest.json (v2) from the v1 album list of the @dj_lucas_80_album_ Archive account.
 *   npx tsx tools/build-dj-lucas-manifest.ts <v1.json> <out.json> [review-dir]
 * v1 = { albums:[{i,t,y,s,n,v,d,c,g,tr:[[file,bytes,secs,est]]}] }.
 * What it adds: per-track flags (d duplicate, m megamix, x intro/outro), pool assignment, DWs Collection split by mood/decade into virtual albums,
 * and a pool list. Albums are never altered or removed: pools honour the flags, Library album queues still play every track. */
import fs from 'node:fs';
import path from 'node:path';
import { cleanArchiveMusicFilename } from '../src/utils/archiveMusicTitle';

type V1Track = [string, number, number, number];
interface V1Album { i: string; t: string; y?: number; s: string; n: number; v?: number; d?: number; c?: string; g?: string; tr: V1Track[] }

const [, , inFile, outFile, reviewDir] = process.argv;
if (!inFile || !outFile) { console.error('usage: tsx tools/build-dj-lucas-manifest.ts <v1.json> <out.json> [review-dir]'); process.exit(2); }
const v1 = JSON.parse(fs.readFileSync(inFile, 'utf8')) as { albums: V1Album[] };

export const POOLS = [
  { id: 'dj-lucas-all-mix', label: 'DJ Lucas · All-Mix', union: ['dj-lucas-80s', 'dj-lucas-12inch', 'dj-lucas-90s-club', 'dj-lucas-classic-hits'] },
  { id: 'dj-lucas-80s', label: 'DJ Lucas · 80s & New Wave' },
  { id: 'dj-lucas-12inch', label: 'DJ Lucas · 12″ Extended & Maxi' },
  { id: 'dj-lucas-90s-club', label: 'DJ Lucas · 90s Eurodance & Club' },
  { id: 'dj-lucas-trance', label: 'DJ Lucas · Trance, Techno & Hi-NRG' },
  { id: 'dj-lucas-classic-hits', label: 'DJ Lucas · Classic Hits' },
  { id: 'dj-lucas-slow', label: 'DJ Lucas · Slow & Ballads' },
  { id: 'dj-lucas-megamix', label: 'DJ Lucas · Non-Stop Megamixes' },
  { id: 'dj-lucas-halloween', label: 'DJ Lucas · Halloween', seasonalMonth: 10 },
];

const poolFor = (series: string): string => {
  const s = series.toLowerCase();
  if (/halloween/.test(s)) return 'dj-lucas-halloween';
  if (/^dws collection$/.test(s)) return 'dws';
  if (/trance|techno|hi-nrg|^underground$/.test(s)) return 'dj-lucas-trance';
  if (/12''|12 inch|maxi|extended|weekender|\bultimate\b/.test(s)) return 'dj-lucas-12inch';
  if (/80s|wave|now remasterizado|break dance|remix tape|anos 80|best of the top singles|lost hits/.test(s)) return 'dj-lucas-80s';
  return 'dj-lucas-90s-club';
};

const norm = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const artistKey = (a: string): string => norm(a.replace(/^the\s+/i, ''));
const MEGA = /mega ?mix|medley|super ?mix|non.?stop/i;
const INTRO_OUTRO = /^(?:\d+[.\-\s]+)?(?:intro|outro)\s*-\s*(?:cliff richard|carpenters)\b/i;

interface T { album: V1Album; idx: number; file: string; bytes: number; secs: number; est: number; flags: string; key: string | null; pool: string; artist: string; title: string; year: number | null; tag: string }
const all: T[] = [];
for (const album of v1.albums) {
  const pool = poolFor(album.s);
  album.tr.forEach(([file, bytes, secs, est], idx) => {
    const p = cleanArchiveMusicFilename(file);
    const y = /-\s*((?:19|20)\d{2})\b/.exec(p.rawFilename); const tg = /-\s*(?:19|20)\d{2}\s*(?:\+{2,}\s*)?([A-Z][A-Z0-9 ./-]*)\.[a-z0-9]+$/.exec(p.rawFilename);
    let flags = '';
    if (pool === 'dws' && INTRO_OUTRO.test(p.rawFilename)) flags += 'x';
    if (pool !== 'dj-lucas-halloween' && MEGA.test(p.title) && secs >= 420) flags += 'm';
    all.push({ album, idx, file, bytes, secs, est, flags, key: p.artist ? `${artistKey(p.artist)}|${norm(p.title)}` : null, pool, artist: p.artist, title: p.title, year: y ? Number(y[1]) : null, tag: tg ? tg[1].trim() : '' });
  });
}

// DWs mood -> virtual-album pool and name
const dwsTarget = (t: T): { pool: string; name: string } => {
  const dec = t.year === null ? 'x' : t.year < 1980 ? '60s & 70s' : t.year < 1990 ? '80s' : '90s & 2000s';
  if (/SLOW|BALLAD|SOFT/.test(t.tag)) return { pool: 'dj-lucas-slow', name: `DWs · Slow ${dec === 'x' ? '' : dec}`.trim() };
  if (/ROCK/.test(t.tag)) return { pool: 'dj-lucas-classic-hits', name: 'DWs · Classic Rock' };
  return { pool: 'dj-lucas-classic-hits', name: `DWs · ${dec === 'x' ? 'More' : dec} Hits` };
};
for (const t of all) if (t.pool === 'dws') t.pool = dwsTarget(t).pool;

// Duplicates are NOT flagged here: src/data/musicDedupe.json (tools/dedupe-report.ts) is the single dedupe for the whole library.
// Near-duplicates (same song, different mix) are only reported.
const nearKey = (t: T): string | null => t.key ? `${artistKey(t.artist)}|${norm(t.title.replace(/\([^)]*\)|\[[^\]]*\]/g, ''))}` : null;
const nearGroups = new Map<string, T[]>();
for (const t of all) { const k = nearKey(t); if (!k || t.flags.includes('d') || t.flags.includes('x')) continue; const g = nearGroups.get(k) ?? []; g.push(t); nearGroups.set(k, g); }

// Albums (unchanged contents + flags) and DWs virtual albums
const byAlbum = new Map<string, T[]>();
for (const t of all) { const l = byAlbum.get(t.album.i) ?? []; l.push(t); byAlbum.set(t.album.i, l); }
const albums = v1.albums.map((a) => {
  const ts = byAlbum.get(a.i)!; const pl = a.s === 'DWs Collection' ? null : ts[0].pool;
  return { i: a.i, t: a.t, ...(a.y ? { y: a.y } : {}), s: a.s, n: a.n, ...(a.v !== undefined ? { v: a.v } : {}), ...(a.d ? { d: a.d } : {}), ...(a.c ? { c: a.c } : {}), ...(a.g ? { g: a.g } : {}), pl,
    tr: ts.map((t) => (t.flags ? [t.file, t.bytes, t.secs, t.est, t.flags] : [t.file, t.bytes, t.secs, t.est])) };
});
const virtualByName = new Map<string, { id: string; t: string; pl: string; tr: unknown[] }>();
const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
for (const a of v1.albums.filter((x) => x.s === 'DWs Collection').sort((x, y) => (x.v ?? 0) - (y.v ?? 0) || x.n - y.n)) {
  for (const t of byAlbum.get(a.i)!) {
    const target = dwsTarget(t); let v = virtualByName.get(target.name);
    if (!v) { v = { id: `dl80-${slug(target.name)}`, t: target.name, pl: target.pool, tr: [] }; virtualByName.set(target.name, v); }
    v.tr.push(t.flags ? [a.i, t.file, t.bytes, t.secs, t.est, t.flags, t.idx + 1] : [a.i, t.file, t.bytes, t.secs, t.est, '', t.idx + 1]);
  }
}
const virtual = [...virtualByName.values()].sort((a, b) => a.t.localeCompare(b.t));

const out = { schema: 'ajn.djLucasAlbums.v2', note: 'dj_lucas_80_album_ MP3 albums. albums.tr=[file,bytes,secs,estFlag,flags?]; flags: m megamix, x intro/outro (duplicates live in musicDedupe.json). virtual.tr=[srcItem,file,bytes,secs,estFlag,flags,partNo]. pl=pool id (null: DWs, see virtual). Pools skip x always, m except in the megamix pool, and anything in musicDedupe.json.',
  source: 'https://archive.org/details/@dj_lucas_80_album_', pools: POOLS, albums, virtual };
fs.writeFileSync(outFile, JSON.stringify(out));

const cnt = (f: (t: T) => boolean): number => all.filter(f).length;
console.log(JSON.stringify({ albums: albums.length, virtual: virtual.map((v) => `${v.t}: ${v.tr.length}`), tracks: all.length, flaggedM: cnt((t) => t.flags.includes('m')), flaggedX: cnt((t) => t.flags.includes('x')), noKey: cnt((t) => !t.key) }, null, 1));
const poolCount = new Map<string, number>(); for (const t of all) if (!t.flags.replace('m', '')) poolCount.set(t.pool, (poolCount.get(t.pool) ?? 0) + 1);
console.log('playable tracks per pool', Object.fromEntries(poolCount));
if (reviewDir) {
  fs.mkdirSync(reviewDir, { recursive: true });
  const rows = ['kind,key,album,file'];
  for (const t of all.filter((x) => x.flags.includes('d'))) rows.push(`duplicate-skipped,"${t.key}","${t.album.t}","${t.file.replace(/"/g, '""')}"`);
  for (const [k, g] of nearGroups) if (g.length > 1) for (const t of g) rows.push(`same-song-other-mix,"${k}","${t.album.t}","${t.file.replace(/"/g, '""')}"`);
  for (const t of all.filter((x) => x.flags.includes('m'))) rows.push(`megamix,"","${t.album.t}","${t.file.replace(/"/g, '""')}"`);
  fs.writeFileSync(path.join(reviewDir, 'dj_lucas_flags_review.csv'), rows.join('\n'));
}
