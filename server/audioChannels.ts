/* Audio & Podcasts channels — two separate collections, two separate rules:
 *  - Rush Limbaugh — On This Day: from the Rush master index (rushIndex.json),
 *    today's month/day across 2005-2017, hours in order, looped 24/7.
 *  - Old-Time Radio: authentic OTR from Archive's oldtimeradio collection,
 *    randomized, preferring broadcasts dated nearest today's month/day.
 * Both resolve MP3 files just in time through the shared Archive limiter. */
import type { Program } from '../src/types';
import { archiveApiFetch } from './archiveLimiter';
import { getRushIndex, resolveRushItem as resolveAudioItem, type RushIndexEntry, type RushTrack } from './rush';
import { buildInfowarsRadioChannel, INFOWARS_CHANNEL_ID } from './infowarsRadio';

const RUSH_EPISODES = 12; // one full show per year, 2005-2017
const OTR_ITEMS = 10;
const OTR_FILES_PER_ITEM = 4;
const CONCURRENCY = 2;

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

/** Circular day-of-year distance between an ISO date and today (month/day only). */
export function dayDistance(isoDate: string, now: Date): number {
  const m = isoDate.match(/^\d{4}-(\d{2})-(\d{2})/);
  if (!m) return Infinity;
  const doy = (mo: number, d: number) => Math.floor((Date.UTC(2001, mo - 1, d) - Date.UTC(2001, 0, 1)) / 86400000);
  const a = doy(+m[1], +m[2]); const b = doy(now.getUTCMonth() + 1, now.getUTCDate());
  const diff = Math.abs(a - b); return Math.min(diff, 365 - diff);
}

function trackProgram(t: RushTrack, o: { guideId: string; channelId: string; title: string; description: string; id: string }): Program {
  return {
    id: o.id, guideId: o.guideId, channelId: o.channelId, title: o.title, description: o.description,
    startTime: 0, endTime: 0, mediaType: 'audio', mediaUrl: t.archivePath, archivePath: t.archivePath,
    sourceClass: 'archive_org', isArchivedSource: true,
    metadata: { durationSeconds: Math.round(t.durationSeconds), durationSource: 'metadata', file: t.file },
  } as Program;
}

/** Rush — On This Day: full shows only (Morning Updates are video prelims, resolved separately), one per year, the date nearest today's month/day
 *  in each year (exactly today's when the year has one), oldest year first. */
export function pickRushEpisodes(index: RushIndexEntry[], now: Date, n = RUSH_EPISODES): RushIndexEntry[] {
  const best = new Map<number, { e: RushIndexEntry; d: number }>();
  for (const e of index) {
    if (e.role === 'morning-update') continue;
    const d = dayDistance(e.date, now);
    if (!Number.isFinite(d)) continue;
    const cur = best.get(e.year);
    if (!cur || d < cur.d || (d === cur.d && e.date < cur.e.date)) best.set(e.year, { e, d });
  }
  return [...best.values()]
    .sort((a, b) => a.d - b.d || a.e.year - b.e.year)
    .slice(0, n).map((x) => x.e)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export async function buildRushChannel(guideId: string, now = new Date()): Promise<Program[]> {
  const eps = pickRushEpisodes(await getRushIndex(), now);
  const resolved = await pool(eps, CONCURRENCY, (e) => resolveAudioItem(e.id).then((r) => ({ e, r })).catch(() => null));
  const programs: Program[] = [];
  for (const x of resolved) {
    if (!x) continue;
    x.r.tracks.forEach((t, h) => programs.push(trackProgram(t, {
      guideId, channelId: 'rush-on-this-day', id: `rush-${x.e.date}-h${h + 1}`,
      title: `Rush Limbaugh — ${x.e.date} (Hour ${h + 1})`, description: `The Rush Limbaugh Show, ${x.e.date}`,
    })));
  }
  return programs;
}

/** Repeatable pseudo-random numbers from a string seed (mulberry32 over an FNV-1a hash). */
export function seededRandom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** The seed changes once a day at 00:00 UTC — the same moment for every viewer. */
export const utcDaySeed = (now: Date) => `otr:${now.toISOString().slice(0, 10)}`;

/** Old-Time Radio: dated items nearest today first; the mix is shuffled with a
 *  per-UTC-day seed, so a day's lineup is the same on every server restart. */
export async function buildOtrChannel(guideId: string, now = new Date(), fetchImpl: typeof fetch = archiveApiFetch, rand: () => number = seededRandom(utcDaySeed(now))): Promise<Program[]> {
  const q = 'collection:oldtimeradio AND mediatype:audio';
  const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&fl[]=identifier&fl[]=title&fl[]=date&rows=300&sort[]=downloads+desc&output=json`;
  const r = await fetchImpl(url);
  if (!r.ok) throw new Error(`OTR search HTTP ${r.status}`);
  const docs: Array<{ identifier: string; title?: string; date?: string }> = (await r.json())?.response?.docs ?? [];
  docs.sort((a, b) => a.identifier.localeCompare(b.identifier)); // independent of Archive's result order
  const shuffled = docs.map((d) => ({ d, k: rand() })).sort((a, b) => a.k - b.k).map((x) => x.d);
  const dated = shuffled.filter((d) => Number.isFinite(dayDistance(String(d.date ?? ''), now)))
    .sort((a, b) => dayDistance(String(a.date), now) - dayDistance(String(b.date), now));
  const picked = [...dated.slice(0, OTR_ITEMS / 2), ...shuffled.filter((d) => !dated.slice(0, OTR_ITEMS / 2).includes(d))].slice(0, OTR_ITEMS);
  const resolved = await pool(picked, CONCURRENCY, (d) => resolveAudioItem(d.identifier).then((x) => ({ d, x })).catch(() => null));
  const programs: Program[] = [];
  for (const it of resolved) {
    if (!it) continue;
    const files = it.x.tracks.map((t) => ({ t, k: rand() })).sort((a, b) => a.k - b.k).slice(0, OTR_FILES_PER_ITEM).map((y) => y.t);
    for (const t of files) {
      const name = t.file.split('/').pop()!.replace(/\.mp3$/i, '').replace(/[_]+/g, ' ').trim();
      programs.push(trackProgram(t, {
        guideId, channelId: 'old-time-radio', id: `otr-${it.d.identifier}-${t.file}`,
        title: name, description: String(it.d.title ?? it.d.identifier),
      }));
    }
  }
  // Interleave shows so the loop doesn't play one series back to back.
  return programs.map((p) => ({ p, k: rand() })).sort((a, b) => a.k - b.k).map((x) => x.p);
}

/* Whole-item Archive audio channels (src/data/archiveAudioChannels.json): every MP3 of one Archive
 * item, in filename order, looped. Same resolver, limiter and bounded-206 proxy as Rush/OTR.
 * A failed resolve returns [] so the caller shows an explicit upstream_error row, never a stand-in. */
/** maxSlots caps the programs listed per day for large items (default 120 in guideRegistry). */
export interface ArchiveAudioChannelSource { id: string; name: string; group: string; itemId: string; source?: string; verifiedAt?: string; maxSlots?: number; }
export async function buildArchiveItemChannel(guideId: string, src: ArchiveAudioChannelSource, now = new Date()): Promise<Program[]> {
  if (src.id === INFOWARS_CHANNEL_ID) return buildInfowarsRadioChannel(guideId, now);
  const r = await resolveAudioItem(src.itemId);
  return r.tracks.map((t, i) => {
    const name = t.file.split('/').pop()!.replace(/\.mp3$/i, '').replace(/[_]+/g, ' ').trim();
    return trackProgram(t, { guideId, channelId: src.id, id: `${src.id}-${i + 1}-${t.file}`, title: name, description: src.name });
  });
}
