// Substack refresh (scheduled by .github/workflows/ajn-substack-refresh.yml). Reads the existing data file, fetches only each subscription's
// newest posts (one request at a time, spaced, 429-aware), MERGES them into the old posts, trims by age and per-publication cap, and writes the
// output file only when something changed. Reuses parseProfile/parseArchive from server/substackNews so there is one parser. It never writes
// when nothing could be fetched, and a corrupt existing file stops the run instead of being replaced by an empty one.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { SUBSTACK_HANDLE, parseArchive, parseProfile, type SubstackItem, type SubstackPub } from '../server/substackNews.ts';

const MAX_AGE_MS = 14 * 24 * 3_600_000;
const PER_PUB_FETCH = 10;
const PER_PUB_KEEP = 12;
const TOTAL_CAP = 400;
const SPACING_MS = Number(process.env.SUBSTACK_SPACING_MS ?? 2000);
const TIMEOUT_MS = 15_000;
const MAX_RETRIES = 2;
const MAX_RETRY_WAIT_MS = 60_000;
const ARCHIVE_RETRIES = 1; // archive calls retry once only; the profile call keeps its own higher count
const BLOCK_STREAK_LIMIT = 5; // this many 403/429 in a row with zero successes = Substack is refusing this runner, stop
const DEADLINE_MS = 20 * 60_000; // stop fetching after 20 min so the job ends itself before the workflow's 25 min timeout
const PROGRESS_EVERY = 10;
const UA = 'ajn-precision-engineering/substack-refresh';

interface DataFile { version: 1; updatedAt: string; pubs: { total: number; ok: number; failed: number }; failed: Record<string, string>; subscriptions: SubstackPub[]; items: SubstackItem[] }

const arg = (n: string): string | undefined => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : undefined; };
const inPath = arg('--in');
const outPath = arg('--out') ?? '.substack/out.json';
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const RETRY_STATUS = new Set([403, 429, 502, 503, 504]); // 403 is seen intermittently from GitHub's runner addresses

async function getJson(url: string, maxRetries = MAX_RETRIES): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (RETRY_STATUS.has(res.status) && attempt < maxRetries) {
      const ra = Number(res.headers.get('retry-after'));
      await res.body?.cancel().catch(() => {});
      await sleep(Math.min(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 15_000 * (attempt + 1), MAX_RETRY_WAIT_MS));
      continue;
    }
    if (!res.ok) { await res.body?.cancel().catch(() => {}); throw new Error(`HTTP ${res.status}`); }
    return await res.json();
  }
}

function loadSeed(): SubstackPub[] {
  try {
    const list = JSON.parse(readFileSync(new URL('./substack-subscriptions.json', import.meta.url), 'utf8')) as unknown;
    return Array.isArray(list) ? list.filter((p): p is SubstackPub => !!p && typeof p.host === 'string' && typeof p.name === 'string' && typeof p.id === 'number') : [];
  } catch { return []; }
}

function loadExisting(): DataFile | null {
  if (!inPath || !existsSync(inPath)) return null;
  const d = JSON.parse(readFileSync(inPath, 'utf8')) as DataFile; // a corrupt existing file must stop the run
  if (!Array.isArray(d.items)) throw new Error('existing file has no items array');
  return d;
}

async function main(): Promise<void> {
  const now = Date.now();
  const old = loadExisting();
  let subs: SubstackPub[] = old?.subscriptions ?? [];
  let profileErr: string | null = null;
  try {
    const list = parseProfile(await getJson(`https://substack.com/api/v1/user/${encodeURIComponent(SUBSTACK_HANDLE)}/public_profile`, 4));
    if (!list.length) throw new Error('profile had no usable subscriptions');
    subs = list;
  } catch (e) { profileErr = `profile: ${(e as Error).message}`; } // keep the last known subscription list
  if (!subs.length) { // first run (or empty file) and the profile request failed: use the committed seed list, never fail on the profile alone
    subs = loadSeed();
    if (subs.length) console.log(`substack-refresh: using seed subscription list (${subs.length}); ${profileErr ?? 'profile not read'}`);
  }
  if (!subs.length) throw new Error(profileErr ?? 'no subscriptions known');

  const fresh: SubstackItem[] = []; const failed: Record<string, string> = {}; let ok = 0;
  const started = Date.now(); let blockStreak = 0; let attempted = 0;
  for (const p of subs) {
    if (Date.now() - started > DEADLINE_MS) { failed[p.host] = 'skipped: run deadline reached'; continue; }
    attempted++;
    try {
      fresh.push(...parseArchive(await getJson(`https://${p.host}/api/v1/archive?sort=new&limit=${PER_PUB_FETCH}`, ARCHIVE_RETRIES), p, now, MAX_AGE_MS, PER_PUB_FETCH));
      ok++; blockStreak = 0; // a quiet publication (no recent posts) is normal, not a failure
    } catch (e) {
      const msg = (e as Error).message;
      failed[p.host] = msg;
      blockStreak = /^HTTP (403|429)$/.test(msg) ? blockStreak + 1 : 0;
      if (ok === 0 && blockStreak >= BLOCK_STREAK_LIMIT) {
        throw new Error(`Substack is refusing this runner: the first ${blockStreak} publications all returned ${msg} (${profileErr ?? 'profile ok'}). Nothing written.`);
      }
    }
    if (attempted % PROGRESS_EVERY === 0) console.log(`substack-refresh: ${attempted}/${subs.length} tried, ${ok} read, ${Object.keys(failed).length} failed`);
    await sleep(SPACING_MS);
  }
  if (ok === 0) throw new Error(`no publication could be read (${Object.keys(failed).length} failed)`);

  const byId = new Map<string, SubstackItem>();
  for (const i of old?.items ?? []) byId.set(i.id, i);
  for (const i of fresh) byId.set(i.id, i);
  const cutoff = now - MAX_AGE_MS;
  const perSource = new Map<string, number>();
  const items: SubstackItem[] = [];
  for (const i of [...byId.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))) {
    if (Date.parse(i.publishedAt) < cutoff) continue;
    const n = perSource.get(i.source) ?? 0;
    if (n >= PER_PUB_KEEP) continue;
    perSource.set(i.source, n + 1);
    items.push(i);
    if (items.length >= TOTAL_CAP) break;
  }

  const failedCount = Object.keys(failed).length;
  const changed = JSON.stringify([items, subs]) !== JSON.stringify([old?.items ?? [], old?.subscriptions ?? []]);
  const out: DataFile = { version: 1, updatedAt: new Date(now).toISOString(), pubs: { total: subs.length, ok, failed: failedCount }, failed: Object.fromEntries(Object.entries(failed).slice(0, 25)), subscriptions: subs, items };
  if (changed) { mkdirSync(dirname(outPath), { recursive: true }); writeFileSync(outPath, JSON.stringify(out) + '\n'); }
  const oldIds = new Set((old?.items ?? []).map((i) => i.id));
  console.log(`substack-refresh: publications ${subs.length}, read ${ok}, failed ${failedCount}; new posts ${items.filter((i) => !oldIds.has(i.id)).length}; kept ${items.length}; changed ${changed}`);
  for (const [h, r] of Object.entries(failed).slice(0, 25)) console.log(`  failed ${h}: ${r}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
}

main().catch((e) => { console.error(`substack-refresh failed: ${(e as Error).message}`); process.exit(1); });
