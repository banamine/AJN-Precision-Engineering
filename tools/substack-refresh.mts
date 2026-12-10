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
const SPACING_MS = 2000;
const TIMEOUT_MS = 15_000;
const MAX_RETRIES = 2;
const MAX_RETRY_WAIT_MS = 60_000;
const UA = 'ajn-precision-engineering/substack-refresh';

interface DataFile { version: 1; updatedAt: string; pubs: { total: number; ok: number; failed: number }; failed: Record<string, string>; subscriptions: SubstackPub[]; items: SubstackItem[] }

const arg = (n: string): string | undefined => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : undefined; };
const inPath = arg('--in');
const outPath = arg('--out') ?? '.substack/out.json';
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function getJson(url: string): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
