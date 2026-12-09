/* Library index: one record per Archive item we have inspected and chosen a
 * playable file for. Two kinds of category:
 *  - search categories: fixed Archive collection queries. Built offline into a
 *    packaged snapshot (scripts/library-snapshot.ts -> src/data/libraryIndex.json)
 *    so a Cloud Run cold start makes no Archive calls; topped up at runtime one
 *    category an hour, a few new items at a time, through the shared limiter.
 *  - guide categories: taken from guides the server already builds (news,
 *    NASA/NOVA, documentaries, Rush) — no extra Archive calls.
 * Items are hidden only when a file check failed twice (unavailable) or no
 * web-playable file exists (unsupported). No Node APIs at import time. */
import { isGenreChannelId } from '../src/guide/genreChannelIds';
import { resolveGenres, inGenrePools } from '../src/search/genreThesaurus';
import type { Program, ScheduleChannel } from '../src/types';
import { selectPlayableFile, type LibraryAvailability, type DurationSource } from './archive/mediaSelector';
import { matchesQuery, scoreMatch } from '../src/search/normalize';
import { archiveApiFetch } from './archiveLimiter';
import { safeFetch } from './safeFetch';
import { groupLibraryResults, findLibrarySeries, type LibrarySeries, type SeriesFile } from './library/series';
import nker150Manifest from '../src/data/nker150Manifest.json';
import { shouldExposeNker150Record } from './nker150Rights';
import { catalogRecords, isCatalogRecord } from './library/catalogRecords';
import { extraLibraryRecords } from './library/extraLibraryRecords';
import { jimboLibraryRecords } from './jimboMovies';
import { jimboTvLibraryRecords } from './britishTv';
import { musicAlbumRecords } from './library/musicAlbumRecords';
export { groupLibraryResults, findLibrarySeries };
export type { LibrarySeries };

export interface LibraryCategory { id: string; label: string; mediaType: 'video' | 'audio' | 'mixed'; query?: string; rows?: number; guide?: { guideId: string; channels: (ch: ScheduleChannel) => boolean } }
export const LIBRARY_CATEGORIES: LibraryCategory[] = [
  // Apollo: the "Apollo N Highlights" set plus Apollo items in NASA collections, video AND audio.
  // A plain full-text search ("Apollo 9 Highlights") returns ~250 hits, most not Apollo at all.
  { id: 'apollo', label: 'Apollo Missions', mediaType: 'mixed', rows: 350, query: 'mediatype:(movies OR audio) AND ((title:(apollo) AND title:(highlights)) OR (collection:(nasa OR nasaaudiocollection OR spaceflight) AND title:(apollo)))' },
  { id: 'newsroom', label: 'Newsroom Feeds', mediaType: 'video', guide: { guideId: 'cable-tv', channels: () => true } },
  { id: 'aerospace', label: 'Aerospace & Science', mediaType: 'video', guide: { guideId: 'science-documentaries', channels: (c) => c.id === 'nasa-missions' || c.id === 'nova-wonders' } },
  { id: 'classic-cinema', label: 'Classic Cinema', mediaType: 'video', query: 'collection:feature_films AND mediatype:movies' },
  { id: 'silent-films', label: 'Silent Films', mediaType: 'video', query: 'collection:silent_films AND mediatype:movies' },
  { id: 'scifi-horror', label: 'Sci-Fi & Horror', mediaType: 'video', query: 'collection:SciFi_Horror AND mediatype:movies' },
  { id: 'classic-tv', label: 'Classic TV', mediaType: 'video', query: 'collection:classic_tv AND mediatype:movies' },
  { id: 'cartoons', label: 'Cartoons', mediaType: 'video', query: 'collection:classic_cartoons AND mediatype:movies' },
  { id: 'educational', label: 'Educational & Industrial', mediaType: 'video', query: 'collection:prelinger AND mediatype:movies' },
  { id: 'newsreels', label: 'Newsreels & Historical', mediaType: 'video', query: 'collection:newsandpublicaffairs AND mediatype:movies' },
  { id: 'documentaries', label: 'Documentaries', mediaType: 'video', guide: { guideId: 'science-documentaries', channels: (c) => c.id.startsWith('doc-') } },
  { id: 'old-time-radio', label: 'Old-Time Radio', mediaType: 'audio', query: 'collection:oldtimeradio AND mediatype:audio' },
  { id: 'audiobooks', label: 'Audiobooks', mediaType: 'audio', query: 'collection:librivoxaudio AND mediatype:audio' },
  { id: 'rush', label: 'Rush Limbaugh', mediaType: 'audio', guide: { guideId: 'audio-podcasts', channels: (c) => c.id === 'rush-on-this-day' } },
  { id: 'classic-tv-channels', label: 'Classic TV Channels', mediaType: 'video', guide: { guideId: 'classic-tv', channels: () => true } },
  { id: 'soaps', label: 'Soap Operas', mediaType: 'video', guide: { guideId: 'classic-tv', channels: (c) => c.id === 'ajn-allmychildren-episodes' || c.id === 'ajn-allmychildren-extras' } },
  { id: 'movie-vault', label: 'Movies Classics', mediaType: 'video', guide: { guideId: 'movies-classics-vault', channels: () => true } },
  { id: 'nker150-special', label: 'nker150 Special Collection', mediaType: 'video' },
  { id: 'concerts', label: 'Live Concerts', mediaType: 'audio' },
  { id: 'fm-broadcasts', label: 'FM Broadcasts', mediaType: 'audio' },
  { id: 'podcast-episodes', label: 'Podcast Episodes', mediaType: 'audio' },
  { id: 'music-albums', label: 'Music Albums (VA)', mediaType: 'audio' },
];
export const ITEMS_PER_SEARCH = 150;

export interface IndexRecord {
  id: string; identifier: string; title: string; description?: string;
  categoryIds: string[]; mediaType: 'video' | 'audio';
  year?: number; decade?: number;
  path: string; file: string; format: string;
  dur: number; durSrc: DurationSource | 'clip' | 'metadata'; durEst: boolean;
  availability: LibraryAvailability; foundBy: string; why: string; indexedAt: string;
  originalCreator?: string; itemSizeBytes?: number | null; fileSizeBytes?: number | null;
  licenseUrl?: string | null; rightsStatus?: 'LISTED' | 'UNKNOWN'; rightsReview?: string; archiveDetailsUrl?: string;
  showId?: string; showLabel?: string; technicalStatus?: string;
  // guide items only: how to play them through the guide's own ids
  channelId?: string; guideId?: string; programId?: string; sourceId?: string; assetId?: string;
  seriesEligible?: boolean; seriesKey?: string; seriesTitle?: string; seriesEpisodeTitle?: string;
  airDate?: string; episodeNumber?: number; kindBadge?: string; sourceFile?: string;
  searchTerms?: string[]; parts?: SeriesFile[]; alternates?: SeriesFile[];
}
export interface LibrarySnapshot { schemaVersion: 1; generatedAt: string; items: IndexRecord[] }

const yearOf = (v: unknown): number | undefined => { const m = /\b(1[89]\d\d|20\d\d)\b/.exec(String(v ?? '')); return m ? Number(m[1]) : undefined; };
const clean = (s: unknown, n = 240) => String(Array.isArray(s) ? s[0] : s ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) || undefined;

/** Search result + item metadata -> index record (or an unsupported marker). */
export function recordFromMetadata(cat: LibraryCategory, doc: any, meta: any, now = new Date()): IndexRecord {
  const mediaType: 'video' | 'audio' = cat.mediaType === 'mixed' ? (String(doc.mediatype ?? meta?.metadata?.mediatype) === 'audio' ? 'audio' : 'video') : cat.mediaType;
  const m = selectPlayableFile(doc.identifier, meta?.files, meta?.metadata?.runtime, mediaType);
  const year = yearOf(doc.year) ?? yearOf(doc.date) ?? yearOf(meta?.metadata?.date) ?? yearOf(meta?.metadata?.year);
  return {
    id: `ia-${doc.identifier}`, identifier: doc.identifier,
    title: clean(doc.title ?? meta?.metadata?.title, 160) ?? doc.identifier, description: clean(meta?.metadata?.description ?? doc.description),
    categoryIds: [cat.id], mediaType, year, decade: year ? Math.floor(year / 10) * 10 : undefined,
    path: m.canonicalPath, file: m.filename, format: m.format, dur: m.durationSeconds, durSrc: m.durationSource, durEst: m.durationEstimated,
    availability: m.availability, foundBy: `${cat.id}: ${cat.query}`, why: m.selectedBecause, indexedAt: now.toISOString(),
  };
}

/** Same item found by two searches -> one record in both categories. */
export function mergeRecords(list: IndexRecord[]): IndexRecord[] {
  const byId = new Map<string, IndexRecord>();
  for (const r of list) {
    const cur = byId.get(r.id);
    if (!cur) { byId.set(r.id, { ...r, categoryIds: [...r.categoryIds] }); continue; }
    for (const c of r.categoryIds) if (!cur.categoryIds.includes(c)) cur.categoryIds.push(c);
  }
  return [...byId.values()];
}

/* ---------------- guide categories ---------------- */
const baseId = (id: string) => id.replace(/:d\d+$/, '');
export function recordsFromGuide(cat: LibraryCategory, channels: ScheduleChannel[], now = new Date()): IndexRecord[] {
  const out: IndexRecord[] = [];
  const seen = new Set<string>();
  for (const ch of channels) {
    if (ch.id === 'classic-network' || ch.id === 'classic-movies' || ch.id === 'classic-westerns' || isGenreChannelId(ch.id)) continue;
    if (!cat.guide!.channels(ch)) continue;
    for (const p of ch.programs ?? []) {
      const mt = (p.metadata ?? {}) as any;
      const path = p.archivePath || p.mediaUrl;
      const id = baseId(p.id);
      if (!path || mt.live || mt.externalClip || seen.has(id)) continue;
      seen.add(id);
      const secs = Number(mt.durationSeconds) || (p.endTimeUtc && p.startTimeUtc ? (Date.parse(p.endTimeUtc) - Date.parse(p.startTimeUtc)) / 1000 : 0);
      const airDate = typeof mt.airDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(mt.airDate) ? mt.airDate : undefined;
      const year = yearOf(mt.year) ?? yearOf(airDate) ?? yearOf(mt.airedUtc) ?? yearOf(mt.date) ?? yearOf(/(\d{4}-\d{2}-\d{2})/.exec(p.id)?.[1]);
      const seriesFiles = (value: unknown): SeriesFile[] | undefined => {
        if (!Array.isArray(value)) return undefined;
        const files = value.filter((v): v is Record<string, unknown> => !!v && typeof v === 'object')
          .filter((v) => typeof v.identifier === 'string' && typeof v.file === 'string' && typeof (v.archivePath ?? v.path) === 'string')
          .map((v) => ({
            id: String(v.id ?? ''),
            identifier: String(v.identifier),
            file: String(v.file),
            path: String(v.archivePath ?? v.path),
            durationSeconds: Math.max(0, Number(v.durationSeconds) || 0),
            bytes: Math.max(0, Number(v.bytes) || 0),
            ...(v.part && typeof v.part === 'object' ? { part: v.part as SeriesFile['part'] } : {}),
          }));
        return files;
      };
      const parts = seriesFiles(mt.segments);
      const alternates = seriesFiles(mt.alternates);
      const searchTerms = Array.isArray(mt.searchTerms)
        ? mt.searchTerms.filter((term: unknown): term is string => typeof term === 'string' && term.length > 0)
        : undefined;
      out.push({
        id, identifier: String(mt.identifier ?? mt.archiveIdentifier ?? ''), title: p.title, description: clean(p.description) ?? ch.name,
        categoryIds: [cat.id], mediaType: p.mediaType === 'audio' ? 'audio' : 'video', year, decade: year ? Math.floor(year / 10) * 10 : undefined,
        path, file: String(mt.file ?? ''), format: String(mt.format ?? ''), dur: Math.round(secs) || 0,
        durSrc: mt.durationSource === 'default' ? 'default' : 'metadata', durEst: !!mt.durationEstimated,
        availability: 'unverified', foundBy: `${cat.id}: guide ${cat.guide!.guideId}/${ch.id}`, why: 'playing in the guide', indexedAt: now.toISOString(),
        channelId: ch.id, guideId: cat.guide!.guideId, programId: id, sourceId: p.sourceId, assetId: p.assetId,
        ...(mt.seriesEligible === true ? { seriesEligible: true } : {}),
        ...(typeof mt.seriesKey === 'string' ? { seriesKey: mt.seriesKey } : {}),
        ...(typeof mt.seriesTitle === 'string' ? { seriesTitle: mt.seriesTitle } : {}),
        ...(typeof mt.seriesEpisodeTitle === 'string' ? { seriesEpisodeTitle: mt.seriesEpisodeTitle } : {}),
        ...(typeof mt.subtitle === 'string' ? { subtitle: mt.subtitle } : {}),
        ...(airDate ? { airDate } : {}),
        ...(Number.isInteger(Number(mt.episodeNumber)) ? { episodeNumber: Number(mt.episodeNumber) } : {}),
        ...(typeof mt.kindBadge === 'string' ? { kindBadge: mt.kindBadge } : {}),
        ...(typeof mt.sourceFile === 'string' ? { sourceFile: mt.sourceFile } : {}),
        ...(searchTerms ? { searchTerms } : {}),
        ...(parts ? { parts } : {}),
        ...(alternates ? { alternates } : {}),
      });
    }
  }
  return out;
}

/* ---------------- runtime state ---------------- */
let searchItems: IndexRecord[] = [];
let snapshotAt: string | null = null;
let guideItems = new Map<string, IndexRecord[]>();
let loaded: Promise<void> | null = null;
const probe = new Map<string, { fails: number; status: LibraryAvailability }>();
export const libraryIndexStats = { snapshotAt: null as string | null, searchItems: 0, guideItems: 0, refreshes: 0, lastRefresh: null as string | null, lastRefreshCategory: null as string | null, lastError: null as string | null, probed: 0, verified: 0, unavailable: 0 };

let catalogRecordsEnabled = true;
let extraLibraryEnabled = true;
/** Test hook. `isolate: true` also drops the built-in concert/FM/podcast catalog records so a test sees only the records it supplied. */
export function setLibraryIndexForTests(items: IndexRecord[] | null, opts: { isolate?: boolean } = {}) { searchItems = items ?? []; loaded = Promise.resolve(); guideItems = new Map(); probe.clear(); catalogRecordsEnabled = !opts.isolate; extraLibraryEnabled = false; }
/** Test hook: search-only extra Library records (edith377 / squidguin) on or off. Off after setLibraryIndexForTests(). */
export function setExtraLibraryForTests(on: boolean) { extraLibraryEnabled = on; }

export async function loadLibrarySnapshot(): Promise<void> {
  loaded ??= (async () => {
    try {
      const mod: any = await import('../src/data/libraryIndex.json');
      const snap = (mod.default ?? mod) as LibrarySnapshot;
      if (snap?.schemaVersion === 1 && Array.isArray(snap.items)) { searchItems = snap.items; snapshotAt = snap.generatedAt; }
    } catch (e: any) { libraryIndexStats.lastError = `snapshot: ${e?.message ?? e}`; }
    libraryIndexStats.snapshotAt = snapshotAt; libraryIndexStats.searchItems = searchItems.length;
  })();
  return loaded;
}

export function setGuideRecords(categoryId: string, records: IndexRecord[]) {
  if (records.length || !guideItems.get(categoryId)?.length) guideItems.set(categoryId, records); // keep last good
  libraryIndexStats.guideItems = [...guideItems.values()].reduce((n, l) => n + l.length, 0);
}

function availability(r: IndexRecord): LibraryAvailability { return probe.get(r.id)?.status ?? r.availability; }
function nker150Records(): IndexRecord[] {
  const rows = (nker150Manifest as unknown as { items: IndexRecord[] }).items ?? [];
  const auditMode = process.env.AJN_NKER150_AUDIT_MODE === '1';
  return rows.filter((item) => shouldExposeNker150Record(item, auditMode)).map((item) => ({
    ...item,
    availability: 'verified',
  }));
}
function allRecords(): IndexRecord[] { return mergeRecords([...searchItems, ...[...guideItems.values()].flat(), ...nker150Records(), ...(catalogRecordsEnabled ? [...catalogRecords(), ...musicAlbumRecords(), ...jimboLibraryRecords(), ...jimboTvLibraryRecords()] : []), ...(extraLibraryEnabled ? extraLibraryRecords() : [])]); }
const visible = (r: IndexRecord) => { const a = availability(r); return a !== 'unavailable' && a !== 'unsupported' && !!r.path; };
function librarySearchFields(r: {
  title?: string; episodeTitle?: string; description?: string; identifier?: string; sourceFile?: string;
  searchTerms?: string[]; parts?: SeriesFile[]; alternates?: SeriesFile[];
}): string[] {
  return [
    r.title ?? '', r.episodeTitle ?? '', r.description ?? '', r.identifier ?? '', r.sourceFile ?? '',
    ...(r.searchTerms ?? []),
    ...(r.parts ?? []).map((file) => file.file),
    ...(r.alternates ?? []).map((file) => file.file),
  ];
}

export interface ItemsQuery { ids?: string[]; category?: string; decade?: number | null; q?: string; mediaType?: string; showId?: string; sort?: string; page?: number; limit?: number }

/** Library sort choices. No `sort` keeps the existing order (best match while searching). Ties always fall back to name, then id, so pages are stable. */
export type LibrarySort = 'name' | 'added' | 'genre';
const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
export function sortLibraryResults<T extends { id: string; title: string; categoryIds?: string[]; indexedAt?: string; episodes?: Array<{ indexedAt?: string }> }>(rows: T[], sort: string | undefined): T[] {
  if (sort !== 'name' && sort !== 'added' && sort !== 'genre') return rows;
  const label = new Map(LIBRARY_CATEGORIES.map((c) => [c.id, c.label]));
  const genre = (r: T) => label.get(r.categoryIds?.[0] ?? '') ?? r.categoryIds?.[0] ?? '~';
  // Date added = when the record entered the library index; a series counts as its newest episode. Records with no date sort last.
  const added = (r: T) => [r.indexedAt ?? '', ...(r.episodes ?? []).map((e) => e.indexedAt ?? '')].reduce((a, b) => (b > a ? b : a), '');
  const byName = (a: T, b: T) => collator.compare(a.title, b.title) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return [...rows].sort((a, b) => {
    if (sort === 'name') return byName(a, b);
    if (sort === 'genre') return collator.compare(genre(a), genre(b)) || byName(a, b);
    const da = added(a), db = added(b);
    return da === db ? byName(a, b) : da < db ? 1 : -1;
  });
}
export function queryLibrary(qy: ItemsQuery) {
  const limit = Math.max(1, Math.min(Number(qy.limit) || 24, 48));
  const page = Math.max(1, Number(qy.page) || 1);
  const q = String(qy.q ?? '').trim().toLowerCase();
  let rows = allRecords().filter(visible);
  if (qy.ids) { const want = new Set(qy.ids); rows = rows.filter((r) => want.has(r.id)); }
  if (qy.category) rows = rows.filter((r) => r.categoryIds.includes(qy.category!));
  if (qy.decade !== undefined && qy.decade !== null) rows = rows.filter((r) => (qy.decade === 0 ? r.decade === undefined : r.decade === qy.decade));
  if (qy.mediaType === 'video' || qy.mediaType === 'audio') rows = rows.filter((r) => r.mediaType === qy.mediaType);
  if (qy.showId) rows = rows.filter((r) => r.showId === qy.showId);
  if (qy.q?.trim()) {
    // Entry 042 §4: a broad word ("classic movies", "dance") also matches its whole pool, in addition to title matches.
    const genres = resolveGenres(qy.q);
    rows = rows.filter((r) => matchesQuery(librarySearchFields(r), qy.q!)
      || (genres.length > 0 && inGenrePools(genres, r, (term) => matchesQuery(librarySearchFields(r), term))));
  }
  const text = String(qy.q ?? '').trim();
  const grouped0 = groupLibraryResults(rows);
  const best = (r: any): number => r.type === 'series'
    ? Math.max(scoreMatch({ title: r.title }, text), ...r.episodes.map((e: any) => scoreMatch(e, text)))
    : scoreMatch(r, text);
  const grouped1 = text ? [...grouped0].sort((a, b) => best(b) - best(a)) : grouped0;
  const grouped = sortLibraryResults(grouped1 as any[], qy.sort) as typeof grouped1;
  const totalItems = grouped.length;
  return { snapshotAt, page, limit, totalItems, totalPages: Math.max(1, Math.ceil(totalItems / limit)),
    rawCount: rows.length, uniqueCount: rows.length, groupCount: grouped.filter((r) => r.type === 'series').length,
    items: grouped.slice((page - 1) * limit, page * limit).map((r) => r.type === 'series'
      ? { ...r, episodes: r.groupingMethod === 'air-date-episode' ? [] : r.episodes.map((e) => ({ ...e, availability: availability(e as unknown as IndexRecord), playbackMode: 'vod' as const })) }
      : { ...r, availability: availability(r as unknown as IndexRecord), playbackMode: 'vod' as const }) };
}

export function getLibrarySeries(groupKey: string, options: { year?: number; q?: string } = {}): LibrarySeries | null {
  const series = findLibrarySeries(allRecords().filter(visible), groupKey);
  if (!series || series.groupingMethod !== 'air-date-episode') return series;
  if (options.year === undefined) return { ...series, episodes: [] };
  const filtered = series.episodes.filter((episode) =>
    (options.year === undefined || episode.year === options.year)
    && (!options.q?.trim() || matchesQuery(librarySearchFields(episode), options.q)
      || inGenrePools(resolveGenres(options.q), episode as { categoryIds?: string[] }, (term) => matchesQuery(librarySearchFields(episode), term))));
  return { ...series, episodes: filtered, episodeCount: filtered.length };
}

export function libraryHeatmap() {
  const rows = allRecords().filter(visible);
  return {
    snapshotAt,
    /** Same unit the grid counts (series grouped, each record once), so the All pill matches the list below it. */
    allTotal: groupLibraryResults(rows).length,
    categories: LIBRARY_CATEGORIES.map((c) => {
      const inCat = rows.filter((r) => r.categoryIds.includes(c.id));
      const byDecade = new Map<number, number>();
      for (const r of inCat) byDecade.set(r.decade ?? 0, (byDecade.get(r.decade ?? 0) ?? 0) + 1);
      return { categoryId: c.id, label: c.label, mediaType: c.mediaType, total: inCat.length,
        decades: [...byDecade].map(([decade, count]) => ({ decade, count })).sort((a, b) => (a.decade || 99999) - (b.decade || 99999)) };
    }),
    nker150Shows: [...new Map(rows
      .filter((r) => r.categoryIds.includes('nker150-special') && r.showId && r.showLabel)
      .map((r) => [r.showId!, { id: r.showId!, label: r.showLabel! }])).values()],
  };
}

/* ---------------- background: file checks + hourly top-up ---------------- */
let probeFetch: typeof fetch | undefined;
export function setLibraryProbeFetchForTests(f?: typeof fetch) { probeFetch = f; }
const archiveHost = (h: string) => h === 'archive.org' || h.endsWith('.archive.org');

/** Read the first 2 bytes of the chosen file. 2 failures (403/404/410) -> unavailable. */
export async function probeRecord(r: IndexRecord): Promise<LibraryAvailability> {
  if (!r.path.startsWith('/download/')) return availability(r);
  const st = probe.get(r.id) ?? { fails: 0, status: r.availability };
  try {
    const { res } = await safeFetch(`https://archive.org${r.path.split('?')[0]}`, { allow: archiveHost, timeoutMs: 15_000, fetchImpl: probeFetch, headers: { Range: 'bytes=0-1', 'User-Agent': 'AJN-Precision-Engineering/LibraryCheck' } });
    const ct = res.headers.get('content-type') ?? '';
    await res.body?.cancel().catch(() => {});
    if ((res.status === 206 || res.status === 200) && !/text\/html/i.test(ct)) { st.fails = 0; st.status = 'verified'; }
    else if ([401, 403, 404, 410].includes(res.status)) { st.fails++; if (st.fails >= 2) st.status = 'unavailable'; }
  } catch { /* network trouble on our side: no verdict */ }
  probe.set(r.id, st);
  libraryIndexStats.probed = probe.size;
  libraryIndexStats.verified = [...probe.values()].filter((p) => p.status === 'verified').length;
  libraryIndexStats.unavailable = [...probe.values()].filter((p) => p.status === 'unavailable').length;
  return st.status;
}

let metaFetch: typeof fetch = archiveApiFetch;
export function setLibraryMetaFetchForTests(f?: typeof fetch) { metaFetch = f ?? archiveApiFetch; }
export const searchUrl = (c: LibraryCategory, rows = c.rows ?? ITEMS_PER_SEARCH) =>
  `https://archive.org/advancedsearch.php?q=${encodeURIComponent(c.query!)}&fl[]=identifier&fl[]=title&fl[]=date&fl[]=year&fl[]=description&fl[]=mediatype&rows=${rows}&page=1&sort[]=downloads+desc&output=json`;

/** Re-run one category's search; inspect up to `maxNew` identifiers not yet indexed. */
export async function topUpCategory(c: LibraryCategory, maxNew = 15): Promise<number> {
  const r = await metaFetch(searchUrl(c), { signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`${c.id} search HTTP ${r.status}`);
  const docs: any[] = (await r.json())?.response?.docs ?? [];
  const known = new Set(searchItems.map((x) => x.identifier));
  const fresh = docs.filter((d) => typeof d?.identifier === 'string' && !known.has(d.identifier)).slice(0, maxNew);
  const added: IndexRecord[] = [];
  for (const d of fresh) {
    try {
      const mr = await metaFetch(`https://archive.org/metadata/${encodeURIComponent(d.identifier)}`, { signal: AbortSignal.timeout(30_000) });
      if (!mr.ok) continue;
      const meta = await mr.json();
      if (meta?.is_dark) continue;
      added.push(recordFromMetadata(c, d, meta));
    } catch { /* skip this one */ }
  }
  // existing items found again by this search join the category too
  const docIds = new Set(docs.map((d) => d.identifier));
  searchItems = mergeRecords([...searchItems.map((x) => (docIds.has(x.identifier) && !x.categoryIds.includes(c.id) ? { ...x, categoryIds: [...x.categoryIds, c.id] } : x)), ...added]);
  libraryIndexStats.searchItems = searchItems.length;
  return added.length;
}

let timers: ReturnType<typeof setInterval>[] = [];
let nextCat = 0;
export function needsProbe(r: IndexRecord): boolean {
  return !r.guideId && !isCatalogRecord(r) && r.path.startsWith('/download/') && r.availability === 'unverified';
}

export function startLibraryBackground(opts: { probeEveryMs?: number; topUpEveryMs?: number } = {}) {
  if (timers.length) return;
  const probeEvery = opts.probeEveryMs ?? 5000, topUpEvery = opts.topUpEveryMs ?? 3600_000;
  let cursor = 0;
  timers.push(setInterval(() => {
    const list = allRecords().filter((r) => needsProbe(r) && !probe.has(r.id));
    const pending = list.length ? list : allRecords().filter((r) => probe.get(r.id)?.status === 'unverified' || (probe.get(r.id)?.fails ?? 0) === 1);
    if (!pending.length) return;
    void probeRecord(pending[cursor++ % pending.length]);
  }, probeEvery));
  timers.push(setInterval(() => {
    const searchCats = LIBRARY_CATEGORIES.filter((c) => c.query);
    const c = searchCats[nextCat++ % searchCats.length];
    topUpCategory(c).then((n) => { libraryIndexStats.refreshes++; libraryIndexStats.lastRefresh = new Date().toISOString(); libraryIndexStats.lastRefreshCategory = `${c.id} (+${n})`; })
      .catch((e) => { libraryIndexStats.lastError = String(e?.message ?? e); });
  }, topUpEvery));
  for (const t of timers) (t as any)?.unref?.();
}
