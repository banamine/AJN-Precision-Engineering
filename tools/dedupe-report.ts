/* Dry-run duplicate report for the whole music library (VA + DJ Lucas). Changes nothing in the app.
 *   npx tsx tools/dedupe-report.ts <out.csv> [reviewed.csv|-] [--overrides tools/music-dedupe-overrides.json] [--skip-out src/data/musicDedupe.json]
 * Override key is (archive_id, filename). Column `override` is auto|keep|skip; blank = auto. Reviewed rows with keep/skip are honoured. */
import fs from 'node:fs';
import { cleanArchiveMusicFilename } from '../src/utils/archiveMusicTitle';
import { exactKey, baseKey, mixTag, DURATION_BAND_SEC } from '../src/utils/songKey';

interface R { col: 'VA' | 'DJ'; id: string; file: string; album: string; artist: string; title: string; secs: number; bytes: number; est: boolean; ek: string; bk: string; tag: string; order: number }
/** Group ids come from the song itself (hash of collection + key), so they do not change when other rows or the parser change. */
const hash = (t: string): string => { let h = 0x811c9dc5; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36).padStart(7, '0'); };
const SIZE_BAND = 0.02;
const VARIANT_GAP_SEC = 25;
const q = (s: unknown): string => `"${String(s ?? '').replace(/"/g, '""')}"`;
const rows: R[] = []; let order = 0;
const load = (f: string, col: 'VA' | 'DJ'): void => { for (const a of JSON.parse(fs.readFileSync(f, 'utf8')).albums) for (const t of a.tr) {
  const p = cleanArchiveMusicFilename(t[0]);
  rows.push({ col, id: a.i, file: t[0], album: a.t, artist: p.artist, title: p.title, secs: t[2], bytes: t[1], est: Boolean(t[3]) || !(t[2] > 0), ek: p.artist ? exactKey(p.artist, p.title) : '', bk: p.artist ? baseKey(p.artist, p.title) : '', tag: mixTag(p.title), order: order++ }); } };
load('src/data/musicAlbumsManifest.json', 'VA'); load('src/data/djLucasAlbumsManifest.json', 'DJ');

const prior = new Map<string, string>();   // reviewed override by (archive_id, filename)
if (process.argv[3] && process.argv[3] !== '-' && fs.existsSync(process.argv[3])) for (const line of fs.readFileSync(process.argv[3], 'utf8').split(/\r?\n/).slice(1)) {
  const m = line.match(/^(?:"(?:[^"]|"")*"|[^,]*)(?:,(?:"(?:[^"]|"")*"|[^,]*))*$/); if (!m) continue;
  const cells = [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((x) => x[1].replace(/^"|"$/g, '').replace(/""/g, '"'));
  const [, , , override, , id, file] = cells; if (override === 'keep' || override === 'skip') prior.set(`${id}\u0000${file}`, override);
}

interface Out { bucket: string; group: string; rank: number; action: string; r: R; delta: number | ''; reason: string }
const out: Out[] = []; const stats: Record<string, number> = {}; const gaps: number[] = []; let gN = 0;
const bump = (k: string, n = 1): void => { stats[k] = (stats[k] ?? 0) + n; };
const pref = (a: R, b: R): number => Number(a.est) - Number(b.est) || a.order - b.order;

for (const col of ['VA', 'DJ'] as const) {
  const byKey = new Map<string, R[]>();
  for (const r of rows) if (r.col === col && r.ek) (byKey.get(r.ek) ?? byKey.set(r.ek, []).get(r.ek)!).push(r);
  for (const list of byKey.values()) {
    if (list.length < 2) continue;
    list.sort(pref);
    const g = `g${hash(`${col}|${list[0].ek}`)}`; const clusters: R[][] = []; const left = list.slice();
    while (left.length) {           // anchor clustering: no chaining drift
      const anchor = left.shift()!; const cl = [anchor];
      for (let i = 0; i < left.length;) {
        const x = left[i];
        const bothReal = !anchor.est && !x.est;
        const same = bothReal ? Math.abs(x.secs - anchor.secs) <= DURATION_BAND_SEC : x.tag === anchor.tag && Math.abs(x.bytes - anchor.bytes) / Math.max(x.bytes, anchor.bytes, 1) <= SIZE_BAND;   // estimated length: absorb only if mix tag matches AND file size is within 2%
        if (bothReal) gaps.push(Math.abs(x.secs - anchor.secs));
        if (same) { cl.push(x); left.splice(i, 1); } else i++;
      }
      clusters.push(cl);
    }
    const anchor0 = clusters[0][0];
    const variantBucket = (r: R): string => {          // a copy that is NOT absorbed by the keeper cluster
      if (r.tag !== anchor0.tag) return 'AUTO_VARIANT_KEEP';
      if (!r.est && !anchor0.est) return Math.abs(r.secs - anchor0.secs) >= VARIANT_GAP_SEC ? 'AUTO_VARIANT_KEEP' : 'NEEDS_REVIEW_DURATION';
      return Math.abs(r.bytes - anchor0.bytes) / Math.max(r.bytes, anchor0.bytes, 1) >= 0.10 ? 'AUTO_VARIANT_KEEP' : 'NEEDS_REVIEW_ESTIMATED';
    };
    const otherBuckets = clusters.slice(1).map((c) => variantBucket(c[0]));
    clusters.forEach((cl, ci) => {
      const sub = clusters.length > 1 ? `${g}_${String.fromCharCode(97 + ci)}` : g;
      const estInvolved = cl.some((x) => x.est);
      const sizeOk = estInvolved && cl.every((x) => Math.abs(x.bytes - cl[0].bytes) / Math.max(x.bytes, 1) <= SIZE_BAND);
      cl.forEach((r, i) => {
        if (cl.length === 1) {
          const bucket = ci === 0 ? (otherBuckets.find((b) => b.startsWith('NEEDS')) ?? 'AUTO_VARIANT_KEEP') : variantBucket(r);
          const d = ci === 0 ? 0 : (r.est || anchor0.est ? Math.round((r.bytes - anchor0.bytes) / Math.max(anchor0.bytes, 1) * 100) : Math.round(r.secs - anchor0.secs));
          out.push({ bucket, group: sub, rank: 1, action: 'KEEP_VARIANT', r, delta: d, reason: ci === 0 ? 'first copy; other copies are different versions' : (r.est || anchor0.est ? `different file size (${d}%) or mix tag` : `same title, different length (${d}s)`) });
          return;
        }
        out.push({ bucket: estInvolved ? (sizeOk ? 'AUTO_EXACT_BY_SIZE' : 'NEEDS_REVIEW_ESTIMATED') : 'AUTO_EXACT', group: sub, rank: i + 1, action: i === 0 ? 'KEEP' : 'SKIP', r, delta: Math.round(r.secs - cl[0].secs),
          reason: estInvolved ? 'estimated length; mix tag and file size (2%) match' : 'exact+len_match' });
      });
    });
  }
}
// same song, other mix (kept, report only)
const exactSeen = new Set(out.map((o) => o.r.ek));
for (const col of ['VA', 'DJ'] as const) {
  const byBase = new Map<string, R[]>(); for (const r of rows) if (r.col === col && r.bk) (byBase.get(r.bk) ?? byBase.set(r.bk, []).get(r.bk)!).push(r);
  for (const list of byBase.values()) { const eks = new Set(list.map((x) => x.ek)); if (eks.size < 2) continue;
    const g = `m${hash(`${col}|${list[0].bk}`)}`; list.sort(pref).forEach((r, i) => out.push({ bucket: 'AUTO_VARIANT_KEEP', group: g, rank: i + 1, action: 'KEEP_VARIANT', r, delta: '', reason: `other mix (${r.tag || 'no tag'})` })); }
}
// cross-collection exact matches (both kept; only a combined pool would skip the second)
const vaK = new Map<string, R>(); for (const r of rows) if (r.col === 'VA' && r.ek && !vaK.has(r.ek)) vaK.set(r.ek, r);
const seenX = new Set<string>();
for (const r of rows) if (r.col === 'DJ' && r.ek && vaK.has(r.ek) && !seenX.has(r.ek)) { seenX.add(r.ek); const g = `x${hash(r.ek)}`;
  out.push({ bucket: 'CROSS_COLLECTION', group: g, rank: 1, action: 'KEEP', r: vaK.get(r.ek)!, delta: 0, reason: 'kept in VA pools' }, { bucket: 'CROSS_COLLECTION', group: g, rank: 2, action: 'KEEP_IN_DJ_SKIP_IN_COMBINED', r, delta: Math.round(r.secs - vaK.get(r.ek)!.secs), reason: 'kept in DJ pools; skipped only in a combined All-Mix' }); }
const unparsed = rows.filter((r) => !r.artist);
fs.writeFileSync(process.argv[2].replace(/\.csv$/, '_unparsed.csv'), '\uFEFF' + ['archive_id,filename,collection,album,title_as_parsed,suggested_artist', ...unparsed.map((r) => [q(r.id), q(r.file), r.col, q(r.album), q(r.title), ''].join(','))].join('\n'));

const order2 = ['NEEDS_REVIEW_DURATION', 'NEEDS_REVIEW_ESTIMATED', 'CROSS_COLLECTION', 'AUTO_EXACT_BY_SIZE', 'AUTO_EXACT', 'AUTO_VARIANT_KEEP'];
out.sort((a, b) => order2.indexOf(a.bucket) - order2.indexOf(b.bucket) || a.group.localeCompare(b.group) || a.rank - b.rank);
const head = 'bucket,dup_group,keeper_rank,override,auto_action,archive_id,filename,collection,album,artist,title,seconds,length_is_estimate,bytes,delta_sec,reason';
const lines = out.map((o) => { const ov = prior.get(`${o.r.id}\u0000${o.r.file}`) ?? 'auto';
  return [o.bucket, o.group, o.rank, ov, o.action, q(o.r.id), q(o.r.file), o.r.col, q(o.r.album), q(o.r.artist), q(o.r.title), o.r.secs, o.r.est ? 'yes' : 'no', o.r.bytes, o.delta, q(o.reason)].join(','); });
fs.writeFileSync(process.argv[2], '﻿' + [head, ...lines].join('\n'));
const byBucket: Record<string, { rows: number; groups: Set<string>; skips: number }> = {};
for (const o of out) { const b = (byBucket[o.bucket] ??= { rows: 0, groups: new Set(), skips: 0 }); b.rows++; if (o.group) b.groups.add(o.group); if (o.action === 'SKIP') b.skips++; }
console.log(JSON.stringify(Object.fromEntries(Object.entries(byBucket).map(([k, v]) => [k, { rows: v.rows, groups: v.groups.size, wouldSkip: v.skips }])), null, 1));
const h = (lo: number, hi: number): number => gaps.filter((g) => g >= lo && g < hi).length;
console.log('length gap histogram (sec) within exact-match groups:', { '0-1': h(0, 1), '1-3': h(1, 3), '3-6': h(3, 6), '6-15': h(6, 15), '15+': h(15, 9999) });
console.log('estimated-length rows', rows.filter((r) => r.est).length, 'of', rows.length, '| no artist', rows.filter((r) => !r.artist).length);
// guards
const ek = new Set(out.filter((o) => o.action === 'SKIP').map((o) => o.r.ek)); for (const o of out) if (o.action === 'SKIP') if (!out.some((p) => p.group === o.group && p.action === 'KEEP')) throw new Error('SKIP without KEEP ' + o.group);
void ek; void exactSeen;

// ---- apply step: the ONLY place that decides what is skipped. Writes the sidecar both pool loaders read. ----
const opt = (n: string): string | undefined => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : undefined);
const skipOut = opt('--skip-out'), ovFile = opt('--overrides');
if (skipOut) {
  const ov = new Map<string, string>();
  if (ovFile) for (const o of JSON.parse(fs.readFileSync(ovFile, 'utf8')).overrides as { id: string; file: string; o: string }[]) ov.set(`${o.id}\u0000${o.file}`, o.o);
  for (const [k, v] of prior) ov.set(k, v);          // a reviewed CSV wins over the saved file
  const keyOf = (r: R): string => `${r.id}\u0000${r.file}`;
  const skip = new Set<string>();
  for (const o of out) if (o.action === 'SKIP') skip.add(keyOf(o.r));
  for (const [k, v] of ov) { if (v === 'skip') skip.add(k); else if (v === 'keep') skip.delete(k); }
  const byEx = new Map<string, R[]>();
  for (const r of rows) if (r.ek) { const k = r.ek; (byEx.get(k) ?? byEx.set(k, []).get(k)!).push(r); }
  const wiped = [...byEx.entries()].filter(([, l]) => l.every((r) => skip.has(keyOf(r)))).map(([k]) => k);
  if (wiped.length) throw new Error(`dedupe would remove every copy of ${wiped.length} songs, e.g. ${wiped.slice(0, 3).join(', ')}`);
  const side: Record<string, string[]> = {};
  for (const k of [...skip].sort()) { const [id, file] = k.split('\u0000'); (side[id] ??= []).push(file); }
  fs.writeFileSync(skipOut, JSON.stringify({ v: 1, note: 'Tracks skipped by pools. Key: archive id -> filenames. Built by tools/dedupe-report.ts; edit tools/music-dedupe-overrides.json, never this file.', skip: side }));
  console.log('skip list written:', skip.size, 'tracks in', Object.keys(side).length, 'albums; overrides applied:', ov.size);
}
