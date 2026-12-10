// Substack posts for the On Air picture reel (Build 2). Reads the public Substack profile of the AJN account to learn its free subscriptions,
// then each publication's own public archive (newest few posts). Pictures are only linked (cover image URL), never downloaded; videos are
// only flagged, never fetched. Unofficial endpoints: any failure is reported by name, the last good list is kept, and an empty result is never
// counted as success. Only substack.com and the publication hosts named by that profile are contacted (every redirect hop is checked).
import { safeFetch, readTextCapped, SafeFetchError } from './safeFetch';
import { cleanImageUrl } from './extraNews';

export const SUBSTACK_HANDLE = 'libertyexpress';
export const SUBSTACK_POSTS_PER_PUB = 6;
export const SUBSTACK_MAX_AGE_MS = 7 * 24 * 3_600_000;
export const SUBSTACK_TTL_MS = 30 * 60_000;
export const SUBSTACK_FAILURE_RETRY_MS = 3 * 60_000;
const TIMEOUT_MS = 12_000;
const MAX_BYTES = 3 * 1024 * 1024;
const CONCURRENCY = 6;
const MAX_PUBS = 120;

export interface SubstackPub { id: number; name: string; host: string }
export interface SubstackItem { id: string; title: string; url: string; source: string; publishedAt: string; image?: string; video?: boolean }
export interface SubstackState { items: SubstackItem[]; pubs: { total: number; ok: number; failed: number }; errors: string[]; fetchedAt: string | null; status: 'ok' | 'error' }

const HOST_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;
const describe = (e: unknown): string => e instanceof SafeFetchError ? `${e.reason}: ${e.message}` : e instanceof Error ? e.message : String(e);
const str = (v: unknown, max = 300): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

/** Subscriptions from a public_profile body. Hosts are the publication's custom domain or `<subdomain>.substack.com`; anything not a plain public hostname is dropped. */
export function parseProfile(body: unknown): SubstackPub[] {
  const subs = (body as { subscriptions?: unknown })?.subscriptions;
  if (!Array.isArray(subs)) return [];
  const out: SubstackPub[] = []; const seen = new Set<string>();
  for (const s of subs) {
    const p = (s as { publication?: Record<string, unknown> })?.publication; if (!p) continue;
    const custom = str(p.custom_domain, 253)?.toLowerCase(); const sub = str(p.subdomain, 63)?.toLowerCase();
    const host = custom ?? (sub ? `${sub}.substack.com` : undefined);
    const name = str(p.name, 80); const id = Number(p.id);
    if (!host || !name || !HOST_RE.test(host) || seen.has(host)) continue;
    seen.add(host); out.push({ id: Number.isFinite(id) ? id : 0, name, host });
  }
  return out.slice(0, MAX_PUBS);
}

/** Recent posts from one archive body (`{posts:[]}` or a bare array). Drops rows with no title, https link or valid not-future date, and anything older than maxAgeMs. */
export function parseArchive(body: unknown, pub: SubstackPub, nowMs: number, maxAgeMs = SUBSTACK_MAX_AGE_MS, limit = SUBSTACK_POSTS_PER_PUB): SubstackItem[] {
  const list = Array.isArray(body) ? body : (body as { posts?: unknown })?.posts;
  if (!Array.isArray(list)) return [];
  const out: SubstackItem[] = [];
  for (const raw of list) {
    const p = raw as Record<string, unknown>;
    const title = str(p?.title, 240); const url = str(p?.canonical_url, 600);
    const when = Date.parse(String(p?.post_date ?? ''));
    if (!title || !url || !/^https:\/\//i.test(url) || !Number.isFinite(when) || when > nowMs + 3_600_000 || nowMs - when > maxAgeMs) continue;
    const image = cleanImageUrl(str(p.cover_image, 600));
    const video = !!(p.videoUpload || p.video_upload_id) || String(p.type ?? '') === 'video';
    out.push({ id: `substack:${pub.id || pub.host}:${String(p.id ?? url)}`, title, url, source: pub.name, publishedAt: new Date(when).toISOString(), ...(image ? { image } : {}), ...(video ? { video: true } : {}) });
  }
  return out.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, limit);
}

export interface SubstackStoreOptions { handle?: string; fetchImpl?: typeof fetch; now?: () => number; ttlMs?: number; failureRetryMs?: number }

export function createSubstackStore(opts: SubstackStoreOptions = {}) {
  const handle = opts.handle ?? SUBSTACK_HANDLE; const now = opts.now ?? Date.now;
  const ttl = opts.ttlMs ?? SUBSTACK_TTL_MS; const failRetry = opts.failureRetryMs ?? SUBSTACK_FAILURE_RETRY_MS;
  let pubs: SubstackPub[] = []; const lastGood = new Map<string, SubstackItem[]>(); const failed = new Map<string, string>();
  let profileError: string | null = null; let fetchedAt: string | null = null; let lastAttempt = 0; let anyFailed = false; let inflight: Promise<void> | null = null;
  const headers = { 'user-agent': 'ajn-precision-engineering/news', accept: 'application/json' };

  async function getJson(url: string, allowed: Set<string>): Promise<unknown> {
    const { res } = await safeFetch(url, { allow: (h) => allowed.has(h), timeoutMs: TIMEOUT_MS, fetchImpl: opts.fetchImpl, headers });
    if (!res.ok) { await res.body?.cancel().catch(() => {}); throw new Error(`HTTP ${res.status}`); }
    return JSON.parse(await readTextCapped(res, MAX_BYTES));
  }
  async function refresh(): Promise<void> {
    lastAttempt = now(); failed.clear(); profileError = null;
    try {
      const list = parseProfile(await getJson(`https://substack.com/api/v1/user/${encodeURIComponent(handle)}/public_profile`, new Set(['substack.com'])));
      if (!list.length) throw new Error('profile had no usable subscriptions');
      pubs = list;
    } catch (e) { profileError = `profile: ${describe(e)}`; } // keep the last known subscription list
    const allowed = new Set(['substack.com', ...pubs.map((p) => p.host)]);
    const queue = [...pubs];
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        try {
          const items = parseArchive(await getJson(`https://${p.host}/api/v1/archive?sort=new&limit=${SUBSTACK_POSTS_PER_PUB}`, allowed), p, now());
          lastGood.set(p.host, items); // a quiet publication (no recent posts) is normal, not a failure
        } catch (e) { failed.set(p.host, describe(e)); }
      }
    }));
    anyFailed = !!profileError || failed.size > 0;
    if (pubs.length > failed.size) fetchedAt = new Date(now()).toISOString();
  }
  async function get(force = false): Promise<SubstackState> {
    const age = now() - lastAttempt; const fresh = lastAttempt > 0 && age < (anyFailed ? failRetry : ttl);
    if (force || !fresh) { inflight ??= refresh().finally(() => { inflight = null; }); await inflight; }
    const cutoff = now() - SUBSTACK_MAX_AGE_MS;
    const items = [...lastGood.values()].flat().filter((i) => Date.parse(i.publishedAt) >= cutoff).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
    const errors = [...(profileError ? [profileError] : []), ...[...failed].slice(0, 10).map(([h, e]) => `${h}: ${e}`)];
    return { items, pubs: { total: pubs.length, ok: pubs.length - failed.size, failed: failed.size }, errors, fetchedAt, status: pubs.length && pubs.length > failed.size ? 'ok' : 'error' };
  }
  return { get };
}
// ---- Scheduled-file reader (replaces live Substack fetching on the server) ----
// A GitHub Action (.github/workflows/ajn-substack-refresh.yml) merges new posts into substack_items.json on the data-substack branch a few times a
// day. The server only READS that file (cached in memory, ETag aware) and never contacts Substack. A failed read keeps the last good list; an empty
// or unusable file never replaces a good list.
export const SUBSTACK_DATA_URL = process.env.SUBSTACK_DATA_URL || 'https://raw.githubusercontent.com/banamine/AJN-Precision-Engineering/data-substack/substack_items.json';
export const SUBSTACK_FILE_TTL_MS = 15 * 60_000;
export const SUBSTACK_FILE_RETRY_MS = 2 * 60_000;
export const SUBSTACK_FILE_MAX_AGE_MS = 14 * 24 * 3_600_000;
interface SubstackDataFile { updatedAt?: string; pubs?: { total?: number; ok?: number; failed?: number }; items?: unknown[] }
const httpsOnly = (v: unknown): string | undefined => (typeof v === 'string' && /^https:\/\//i.test(v) ? v : undefined);
function cleanItem(raw: unknown): SubstackItem | null {
  const o = raw as Record<string, unknown> | null;
  const id = str(o?.id, 200); const title = str(o?.title, 240); const url = httpsOnly(o?.url); const source = str(o?.source, 80);
  const when = Date.parse(String(o?.publishedAt ?? ''));
  if (!id || !title || !url || !source || !Number.isFinite(when)) return null;
  const image = httpsOnly(o?.image);
  return { id, title, url, source, publishedAt: new Date(when).toISOString(), ...(image ? { image } : {}), ...(o?.video === true ? { video: true } : {}) };
}
export function createSubstackFileStore(opts: { url?: string; fetchImpl?: typeof fetch; now?: () => number } = {}) {
  const url = opts.url ?? SUBSTACK_DATA_URL; const now = opts.now ?? Date.now; const doFetch = opts.fetchImpl ?? fetch;
  let state: SubstackState = { items: [], pubs: { total: 0, ok: 0, failed: 0 }, errors: [], fetchedAt: null, status: 'error' };
  let etag: string | null = null; let lastAttempt = 0; let lastOk = false; let inflight: Promise<void> | null = null;
  async function load(): Promise<void> {
    lastAttempt = now();
    try {
      const headers: Record<string, string> = { 'user-agent': 'ajn-precision-engineering/news', accept: 'application/json' };
      if (etag) headers['if-none-match'] = etag;
      const res = await doFetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status === 304) { lastOk = true; return; }
      if (!res.ok) { await res.body?.cancel().catch(() => {}); throw new Error(`HTTP ${res.status}`); }
      const body = JSON.parse(await readTextCapped(res, MAX_BYTES)) as SubstackDataFile;
      const items = (Array.isArray(body.items) ? body.items : []).map(cleanItem).filter((i): i is SubstackItem => i !== null);
      if (!items.length) throw new Error('data file has no usable items');
      const p = body.pubs ?? {};
      state = { items, pubs: { total: Number(p.total) || 0, ok: Number(p.ok) || 0, failed: Number(p.failed) || 0 }, errors: [], fetchedAt: str(body.updatedAt, 40) ?? null, status: 'ok' };
      etag = res.headers.get('etag'); lastOk = true;
    } catch (e) {
      lastOk = false; // keep the last good list and report the failure by name
      state = { ...state, errors: [`data file: ${describe(e)}`], status: state.items.length ? 'ok' : 'error' };
    }
  }
  async function get(force = false): Promise<SubstackState> {
    const fresh = lastAttempt > 0 && now() - lastAttempt < (lastOk ? SUBSTACK_FILE_TTL_MS : SUBSTACK_FILE_RETRY_MS);
    if (force || !fresh) { inflight ??= load().finally(() => { inflight = null; }); await inflight; }
    const cutoff = now() - SUBSTACK_FILE_MAX_AGE_MS;
    return { ...state, items: state.items.filter((i) => Date.parse(i.publishedAt) >= cutoff) };
  }
  return { get };
}
const fileStore = createSubstackFileStore();
export const getSubstackNews = (): Promise<SubstackState> => fileStore.get();
