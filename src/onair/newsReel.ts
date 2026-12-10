// Picture reel for the On Air News Digest: pure logic (no React, no clock reads).
// Builds a pool of picture slides from news headlines and steps through it on a fixed beat.

export const REEL_SLIDE_MS = 9_000;
export const MIN_IMAGE_WIDTH = 320;
export const TIER1_MS = 6 * 3_600_000;
export const TIER2_MS = 24 * 3_600_000;
export const TIER3_MS = 48 * 3_600_000;
export const MIN_POOL = 25;
export const MAX_POOL = 60;
export const PER_SOURCE_CAP = 8;

export interface ReelInput {
  id: string;
  text: string;
  publishedMs: number;
  source: string;
  url?: string;
  image?: string;
  video?: boolean;
}

export interface ReelSlide {
  id: string;
  image: string;
  headline: string;
  source: string;
  publishedMs: number;
  url?: string;
  kind: 'image' | 'video';
}

/** https only, sane length, and not an obvious pixel/logo/favicon/placeholder. Returns the clean URL or null. */
export function usableImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || s.length > 600) return null;
  let u: URL;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const path = u.pathname.toLowerCase();
  if (/\.(svg|ico|gif)(\?|$)/.test(path)) return null;
  if (/(^|[\/_.-])(1x1|pixel|spacer|blank|tracking|beacon|favicon|sprite|placeholder|logo)([\/_.-]|$)/.test(path)) return null;
  return u.toString();
}

const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'at', 'by', 'with', 'is', 'are', 'was', 'were', 'be', 'as', 'it', 'its', 'this', 'that', 'from', 'after', 'over', 'says', 'say']);

export function titleTokens(title: string): string[] {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOP.has(t));
}

/** Overlap coefficient on word sets; only meaningful when both titles have >= 4 tokens. */
export function titlesOverlap(a: string[], b: string[], threshold = 0.75): boolean {
  if (a.length < 4 || b.length < 4) return false;
  const sb = new Set(b);
  let hit = 0;
  for (const t of new Set(a)) if (sb.has(t)) hit++;
  const denom = Math.min(new Set(a).size, sb.size);
  return denom > 0 && hit / denom >= threshold;
}

/** No two neighbours from the same source where avoidable. Keeps order otherwise. */
export function spreadSources<T extends { source: string }>(items: T[]): T[] {
  const out: T[] = [];
  const rest = items.slice();
  while (rest.length) {
    const last = out.length ? out[out.length - 1].source : '';
    let idx = rest.findIndex((x) => x.source !== last);
    if (idx < 0) idx = 0;
    out.push(rest.splice(idx, 1)[0]);
  }
  return out;
}

/** Round-robin by source (newest first inside each source) so one outlet cannot dominate a tier. */
function interleave(items: ReelInput[]): ReelInput[] {
  const bySource = new Map<string, ReelInput[]>();
  for (const it of items) {
    const arr = bySource.get(it.source) ?? [];
    arr.push(it);
    bySource.set(it.source, arr);
  }
  const queues = [...bySource.values()].map((q) => q.sort((a, b) => b.publishedMs - a.publishedMs).slice(0, PER_SOURCE_CAP));
  queues.sort((a, b) => b[0].publishedMs - a[0].publishedMs);
  const out: ReelInput[] = [];
  let more = true;
  while (more) {
    more = false;
    for (const q of queues) {
      const x = q.shift();
      if (x) { out.push(x); more = true; }
    }
  }
  return out;
}

export interface PoolOptions { /** Oldest story allowed (default 48 h). */ maxAgeMs?: number; /** Backfill from older stories until the pool has this many (default MIN_POOL). */ minPool?: number }

export function buildReelPool(items: ReelInput[], nowMs: number, opts: PoolOptions = {}): ReelSlide[] {
  const maxAge = opts.maxAgeMs ?? TIER3_MS;
  const minPool = opts.minPool ?? MIN_POOL;
  const seenId = new Set<string>();
  const seenImg = new Set<string>();
  const keptTokens: string[][] = [];
  const t1: ReelInput[] = [];
  const t2: ReelInput[] = [];
  const t3: ReelInput[] = [];
  const sorted = items.slice().sort((a, b) => b.publishedMs - a.publishedMs);
  const clean = new Map<string, string>();
  for (const it of sorted) {
    const img = usableImageUrl(it.image);
    if (!img || !it.text || !it.id) continue;
    if (!Number.isFinite(it.publishedMs) || it.publishedMs > nowMs + 5 * 60_000) continue; // future-dated
    const age = nowMs - it.publishedMs;
    if (age > maxAge) continue;
    if (seenId.has(it.id) || seenImg.has(img)) continue;
    const tok = titleTokens(it.text);
    if (keptTokens.some((k) => titlesOverlap(tok, k))) continue;
    seenId.add(it.id);
    seenImg.add(img);
    keptTokens.push(tok);
    clean.set(it.id, img);
    if (age < TIER1_MS) t1.push(it);
    else if (age < TIER2_MS) t2.push(it);
    else t3.push(it);
  }
  let ordered = [...interleave(t1), ...interleave(t2)];
  if (ordered.length < minPool) ordered = ordered.concat(interleave(t3).slice(0, minPool - ordered.length));
  ordered = ordered.slice(0, MAX_POOL);
  // Tiers stay in order for freshness, but neighbours from one outlet are pushed apart.
  const spread = spreadSources(ordered);
  return spread.map((it) => ({
    id: it.id,
    image: clean.get(it.id) as string,
    headline: it.text,
    source: it.source,
    publishedMs: it.publishedMs,
    url: it.url,
    kind: it.video ? 'video' : 'image',
  }));
}

export function ageLabel(publishedMs: number, nowMs: number): string {
  const m = Math.max(0, Math.floor((nowMs - publishedMs) / 60_000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.floor(h / 24)} d ago`;
}

/** First slide at or after `start` (wrapping) whose picture has not failed or come in too small. -1 when every slide is bad. */
export function firstGoodIndex(slides: ReelSlide[], start: number, bad: Record<string, boolean>): number {
  const n = slides.length;
  for (let k = 0; k < n; k++) { const i = (start + k) % n; if (!bad[slides[i].id]) return i; }
  return -1;
}

export interface ReelState {
  frozen: ReelSlide[];
  startCount: number;
}

/**
 * Frozen pool per lap: the live pool is adopted only when the reel starts or a full lap of the frozen pool
 * has completed, so slides never jump mid-lap. `count` is the running slide counter (resume-safe).
 */
export function reelStep(prev: ReelState | null, livePool: ReelSlide[], count: number): { state: ReelState; index: number } {
  let state = prev;
  if (!state || state.frozen.length === 0 || count - state.startCount >= state.frozen.length) {
    if (!state || livePool.length > 0 || state.frozen.length === 0) state = { frozen: livePool, startCount: count };
    else state = { frozen: state.frozen, startCount: count };
  }
  const len = state.frozen.length;
  return { state, index: len ? count % len : 0 };
}
