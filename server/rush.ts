/* Rush archive: master index ("what exists") + just-in-time episode resolver
 * ("what files, how long"). The index is a bundled file built offline by
 * scripts/build-rush-index.ts; nothing here searches Archive at runtime.
 * Durations are resolved only for an episode someone asks for, then cached. */
// Namespace imports: the frontend bundle pulls guideRegistry in, and Vite stubs
// node builtins with an empty module that has no named exports.
import * as fs from 'node:fs';
import * as nodePath from 'node:path';
import { archiveApiFetch } from './archiveLimiter';

export type RushRole = 'morning-update' | 'full-show';
export type RushKind = 'video' | 'audio';
export interface RushIndexEntry { id: string; date: string; year: number; role?: RushRole; }
export interface RushTrack { file: string; durationSeconds: number; size?: number; format?: string; archivePath: string; mediaUrl: string; }
export interface RushResolvedItem {
  id: string; role: RushRole; kind: RushKind; source: 'cache' | 'archive' | 'manifest'; resolvedAt: string; tracks: RushTrack[];
}
export interface RushUnavailableItem {
  id: string; role: 'morning-update'; kind: 'video'; unavailable: { reason: string };
}
export type RushItemResolution = RushResolvedItem | RushUnavailableItem;
interface CacheEntry { resolvedAt: string; kind?: RushKind; files: Array<Omit<RushTrack, 'archivePath' | 'mediaUrl'>>; }

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export function isValidRushDate(date: string): boolean {
  if (!DATE.test(date)) return false;
  const [year, month, day] = date.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}
// Loaded lazily (dynamic import): the frontend bundle pulls guideRegistry in,
// and a static import would ship the whole index to every browser.
let rushIndexCache: RushIndexEntry[] | null = null;
export async function getRushIndex(): Promise<RushIndexEntry[]> {
  if (!rushIndexCache) {
    const mod: any = await import('../src/data/rushIndex.json');
    rushIndexCache = ((mod.default ?? mod) as RushIndexEntry[]).filter((e) =>
      e && typeof e.id === 'string' && isValidRushDate(e.date)
      && (e.role === 'morning-update' || e.role === 'full-show'));
  }
  return rushIndexCache;
}

// Durable on a PC/dev box; on Cloud Run it lives only as long as the instance.
// Nothing here may run at import time: the browser bundle also evaluates this
// module (via guideRegistry), where `process` and `fs` do not exist — a top-level
// process.cwd() crashed the whole page on "Initializing AJN System".
let CACHE_FILE = '';
let cache: Record<string, CacheEntry> | null = null;
function loadCache(): Record<string, CacheEntry> {
  if (cache) return cache;
  cache = {};
  try {
    CACHE_FILE = process.env.RUSH_CACHE_FILE || nodePath.join(process.cwd(), '.cache', 'rush-durations.json');
    cache = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  } catch { /* first run, or not on a server */ }
  return cache!;
}
function saveCache() {
  if (!CACHE_FILE) return;
  try {
    fs.mkdirSync(nodePath.join(CACHE_FILE, '..'), { recursive: true });
    fs.writeFileSync(`${CACHE_FILE}.tmp`, JSON.stringify(cache));
    fs.renameSync(`${CACHE_FILE}.tmp`, CACHE_FILE);
  } catch (e) { console.warn('[Rush] duration cache not saved:', (e as Error).message); }
}

export const rushStats = { cacheHits: 0, archiveCalls: 0 };
let fetchImpl: typeof fetch = archiveApiFetch;
export function setRushFetchForTests(f?: typeof fetch) { fetchImpl = f ?? archiveApiFetch; cache = {}; snapshotSeeded = true; /* tests never read the packaged snapshot */ rushStats.cacheHits = 0; rushStats.archiveCalls = 0; }

function seconds(v: unknown): number {
  if (typeof v === 'number') return v;
  const s = String(v ?? '');
  if (s.includes(':')) return s.split(':').reduce((t, p) => t * 60 + Number(p), 0);
  return Number(s);
}
const track = (id: string, f: CacheEntry['files'][number]): RushTrack => {
  const archivePath = `/download/${encodeURIComponent(id)}/${f.file.split('/').map(encodeURIComponent).join('/')}`;
  return { ...f, archivePath, mediaUrl: `/api/archive/proxy?path=${encodeURIComponent(archivePath)}` };
};

/** Packaged Morning Update eligibility manifest (src/data/rushMuManifest.json, built offline by tools/build_rush_mu_manifest.py).
 *  When it has items it is the only rule: an id in `items` plays that exact file (h.264 IA derivative, or an original ffprobe-verified h264+aac),
 *  any other id is unavailable with its recorded reason. No runtime metadata call, no guessing. An empty manifest keeps the metadata rule below. */
export interface RushMuEntry { file: string; kind: 'ia' | 'original-verified'; durationSeconds: number; size?: number; format?: string; videoCodec?: string; audioCodec?: string }
export interface RushMuManifest { schemaVersion: 1; builtAt?: string; items: Record<string, RushMuEntry>; rejected?: Record<string, string> }
let muManifest: RushMuManifest | null = null;
let muCount = 0;
async function loadMuManifest(): Promise<RushMuManifest> {
  if (muManifest) return muManifest;
  try {
    const mod: any = await import('../src/data/rushMuManifest.json');
    const m = (mod.default ?? mod) as RushMuManifest;
    muManifest = m && typeof m.items === 'object' && m.items ? m : { schemaVersion: 1, items: {} };
  } catch { muManifest = { schemaVersion: 1, items: {} }; }
  muCount = Object.keys(muManifest.items).length;
  return muManifest;
}
export function setRushMuManifestForTests(m?: RushMuManifest) { muManifest = m ?? { schemaVersion: 1, items: {} }; muCount = Object.keys(muManifest.items).length; }

/** MP4 selection: prefer the h.264 IA derivative, otherwise the item's original MP4. */
export function morningUpdateFilesFromMetadata(meta: any, _id?: string): CacheEntry['files'] {
  const files = (Array.isArray(meta?.files) ? meta.files : [])
    .filter((f: any) => f && typeof f.name === 'string' && /\.mp4$/i.test(f.name) && !/^true$/i.test(String(f.private ?? '')))
    .map((f: any) => ({
      raw: f,
      file: String(f.name),
      durationSeconds: seconds(f.length),
      size: f.size ? Number(f.size) : undefined,
      format: typeof f.format === 'string' ? f.format : undefined,
    }))
    .filter((f: any) => f.durationSeconds > 0);

  const derivatives = files.filter((f: any) =>
    /\.ia\.mp4$/i.test(f.file) && /h\.?264\s+ia/i.test(String(f.format ?? '')))
    .sort((a: any, b: any) => a.file.localeCompare(b.file));
  if (derivatives.length) {
    const { file, durationSeconds, size, format } = derivatives[0];
    return [{ file, durationSeconds, size, format }];
  }

  // Owner decision 2026-12-10: no per-file gate. No .ia.mp4 derivative -> play the item's original MP4.
  // A file that really fails to play surfaces as an explicit error in the player, never a silent fallback.
  const original = files
    .filter((f: any) => f.raw.source === 'original' && !/\.ia\.mp4$/i.test(f.file) && /mpeg4/i.test(String(f.format ?? '')))
    .sort((a: any, b: any) => a.file.localeCompare(b.file))[0];
  if (!original) return [];
  const { file, durationSeconds, size, format } = original;
  return [{ file, durationSeconds, size, format }];
}


/** The playable MP3s of one Archive item's metadata: not private, uploaded originals preferred (derivatives only if that is all there is),
 *  known duration, natural filename order. Shared by the live resolver and tools/build-audio-snapshot.ts so both always agree. */
export function filesFromMetadata(meta: any): CacheEntry['files'] {
  const mp3 = (meta?.files ?? []).filter((f: any) => /\.mp3$/i.test(f.name) && String(f.private) !== 'true');
  const originals = mp3.filter((f: any) => f.source === 'original');
  const chosenMp3 = (originals.length ? originals : mp3)
    .map((f: any) => ({ file: String(f.name), durationSeconds: seconds(f.length), size: f.size ? Number(f.size) : undefined, format: f.format }))
    .filter((f: any) => f.durationSeconds > 0)
    .sort((a: any, b: any) => a.file.localeCompare(b.file, undefined, { numeric: true }));
  // Preserve the historical MP3 selection exactly. M4A/AAC are fallbacks only
  // when an item has no admissible, positive-duration MP3.
  if (chosenMp3.length) return chosenMp3;
  for (const extension of ['m4a', 'aac']) {
    const candidates = (meta?.files ?? []).filter((f: any) => new RegExp(`\\.${extension}$`, 'i').test(String(f.name ?? '')) && !/^true$/i.test(String(f.private ?? '')));
    const preferred = candidates.filter((f: any) => f.source === 'original');
    const playable = (preferred.length ? preferred : candidates)
      .map((f: any) => ({ file: String(f.name), durationSeconds: seconds(f.length), size: f.size ? Number(f.size) : undefined, format: f.format }))
      .filter((f: any) => f.durationSeconds > 0)
      .sort((a: any, b: any) => a.file.localeCompare(b.file, undefined, { numeric: true }));
    if (playable.length) return playable;
  }
  return [];
}

/** Packaged snapshot of every whole-item audio channel's tracks (src/data/audioItemSnapshot.json, built by tools/build-audio-snapshot.ts).
 *  A cold server (Cloud Run starts with no disk cache) answers from it with zero Archive calls; anything already in the
 *  live/disk cache wins, and an item missing from the snapshot is still resolved from Archive as before. */
let snapshotSeeded = false;
async function seedSnapshot() {
  if (snapshotSeeded) return;
  snapshotSeeded = true;
  try {
    const mod: any = await import('../src/data/audioItemSnapshot.json');
    const items = (mod.default ?? mod)?.items ?? {};
    const c = loadCache();
    for (const [id, e] of Object.entries<any>(items)) if (!c[id] && Array.isArray(e?.files) && e.files.length) c[id] = { resolvedAt: String(e.resolvedAt ?? ''), kind: 'audio', files: e.files };
  } catch { /* no snapshot packaged: fall back to Archive */ }
}

async function fetchArchiveMetadata(id: string): Promise<any> {
  rushStats.archiveCalls++;
  // Archive answers 502/ECONNRESET in bursts (seen at boot): retry transient failures before giving up.
  let r: Response | undefined; let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try { r = await fetchImpl(`https://archive.org/metadata/${encodeURIComponent(id)}`); if (r.ok || (r.status < 500 && r.status !== 429)) break; }
    catch (e) { lastErr = e; r = undefined; }
    if (attempt < 2) await new Promise((res) => setTimeout(res, attempt === 0 ? 700 : 2000));
  }
  if (!r) throw Object.assign(new Error(`metadata fetch failed: ${(lastErr as Error)?.message ?? 'network'}`), { status: 502 });
  if (!r.ok) throw Object.assign(new Error(`metadata HTTP ${r.status}`), { status: 502 });
  const meta: any = await r.json();
  if (meta?.is_dark || !Array.isArray(meta?.files)) throw Object.assign(new Error('item unavailable'), { status: 404 });
  return meta;
}

/** Files + durations for one Archive item: audio full shows retain the existing
 *  resolver; Morning Updates use the verified MP4 selection rule. */
export function resolveRushItem(id: string): Promise<RushResolvedItem>;
export function resolveRushItem(id: string, role: 'full-show'): Promise<RushResolvedItem>;
export function resolveRushItem(id: string, role: 'morning-update'): Promise<RushItemResolution>;
export function resolveRushItem(id: string, role: RushRole): Promise<RushItemResolution>;
export async function resolveRushItem(id: string, role: RushRole = 'full-show'): Promise<RushItemResolution> {
  if (role === 'morning-update') {
    try {
      const man = await loadMuManifest();
      if (muCount > 0) {
        const e = man.items[id];
        if (!e) return { id, role, kind: 'video', unavailable: { reason: man.rejected?.[id] ?? 'Not eligible in the Morning Update manifest (no h.264 IA derivative and no verified original)' } };
        rushStats.cacheHits++;
        const { file, durationSeconds, size, format } = e;
        return { id, role, kind: 'video', source: 'manifest', resolvedAt: man.builtAt ?? '', tracks: [track(id, { file, durationSeconds, size, format })] };
      }
      const hit = loadCache()[id];
      if (hit?.kind === 'video' && hit.files.length) {
        rushStats.cacheHits++;
        return { id, role, kind: 'video', source: 'cache', resolvedAt: hit.resolvedAt, tracks: hit.files.map((f) => track(id, f)) };
      }
      const meta = await fetchArchiveMetadata(id);
      const files = morningUpdateFilesFromMetadata(meta, id);
      if (!files.length) return { id, role, kind: 'video', unavailable: { reason: 'No verified H.264/AAC MP4 source is available' } };
      const entry = { resolvedAt: new Date().toISOString(), kind: 'video' as const, files };
      loadCache()[id] = entry;
      saveCache();
      return { id, role, kind: 'video', source: 'archive', resolvedAt: entry.resolvedAt, tracks: files.map((f) => track(id, f)) };
    } catch (error) {
      return { id, role, kind: 'video', unavailable: { reason: (error as Error)?.message || 'Morning Update metadata is unavailable' } };
    }
  }

  await seedSnapshot();
  const hit = loadCache()[id];
  if (hit && (hit.kind ?? 'audio') === 'audio') {
    rushStats.cacheHits++;
    return { id, role, kind: 'audio', source: 'cache', resolvedAt: hit.resolvedAt, tracks: hit.files.map((f) => track(id, f)) };
  }
  const meta = await fetchArchiveMetadata(id);
  const files = filesFromMetadata(meta);
  if (!files.length) throw Object.assign(new Error('no MP3 with a known duration'), { status: 422 });
  const entry = { resolvedAt: new Date().toISOString(), kind: 'audio' as const, files };
  loadCache()[id] = entry;
  saveCache();
  return { id, role, kind: 'audio', source: 'archive', resolvedAt: entry.resolvedAt, tracks: files.map((f: any) => track(id, f)) };
}

/** Resolve each role independently. A failed Morning Update is a typed unavailable
 *  row; a failed Full Show remains a real date-level error. */
export async function resolveRushDay(
  entries: RushIndexEntry[],
  resolver: (id: string, role: RushRole) => Promise<RushItemResolution> = resolveRushItem,
): Promise<Array<RushIndexEntry & RushItemResolution>> {
  const settled = await Promise.allSettled(entries.map((entry) => resolver(entry.id, entry.role ?? 'full-show')));
  return settled.map((result, index) => {
    const entry = entries[index];
    const role = entry.role ?? 'full-show';
    if (result.status === 'fulfilled') {
      if (!('unavailable' in result.value)) return { ...entry, ...result.value };
      if (role === 'morning-update') return { ...entry, ...result.value };
      throw Object.assign(new Error(result.value.unavailable.reason), { status: 422 });
    }
    if (role === 'morning-update') {
      return { ...entry, id: entry.id, role: 'morning-update', kind: 'video', unavailable: { reason: (result.reason as Error)?.message || 'Morning Update is unavailable' } };
    }
    throw result.reason;
  });
}

export async function rushEpisodesOn(date: string): Promise<RushIndexEntry[]> {
  return isValidRushDate(date) ? (await getRushIndex()).filter((e) => e.date === date) : [];
}

/** The first indexed date after `date` (not "tomorrow": gaps are normal), or null at the end of the archive. */
export async function nextRushDate(date: string): Promise<string | null> {
  if (!isValidRushDate(date)) return null;
  let best: string | null = null;
  for (const e of await getRushIndex()) if (e.date > date && (!best || e.date < best)) best = e.date;
  return best;
}
