import test from 'node:test';
import assert from 'node:assert/strict';
import { firstGoodIndex, usableImageUrl, buildReelPool, reelStep, ageLabel, MAX_POOL, MIN_POOL, type ReelInput } from './newsReel.ts';

const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);
const H = 3_600_000;
const mk = (i: number, src: string, ageH: number, over: Partial<ReelInput> = {}): ReelInput => ({
  id: `id${i}`, text: `Unique story number ${i} alpha${i} beta${i} gamma${i} delta${i}`, publishedMs: NOW - ageH * H,
  source: src, url: `https://x.test/${i}`, image: `https://img.test/p${i}.jpg`, ...over,
});

test('usableImageUrl', () => {
  assert.equal(usableImageUrl('http://a.test/x.jpg'), null);
  assert.equal(usableImageUrl('https://a.test/x.svg'), null);
  assert.equal(usableImageUrl('https://a.test/favicon.png'), null);
  assert.equal(usableImageUrl('https://a.test/img/logo-small.png'), null);
  assert.equal(usableImageUrl('https://a.test/1x1.jpg'), null);
  assert.equal(usableImageUrl(undefined), null);
  assert.ok(usableImageUrl('https://a.test/photos/big.jpg?w=800'));
});
test('drops pictureless, future-dated, over 48h', () => {
  const pool = buildReelPool([mk(1, 'A', 1, { image: undefined }), mk(2, 'A', -2), mk(3, 'A', 50), mk(4, 'B', 2)], NOW);
  assert.deepEqual(pool.map((p) => p.id), ['id4']);
});
test('24-48h only backfills when pool is small', () => {
  const fresh = Array.from({ length: 5 }, (_, i) => mk(i, 'S' + (i % 3), 2 + i));
  const old = Array.from({ length: 5 }, (_, i) => mk(100 + i, 'S' + (i % 3), 30 + i));
  assert.equal(buildReelPool([...fresh, ...old], NOW).length, 10);
  const big = Array.from({ length: MIN_POOL + 3 }, (_, i) => mk(200 + i, 'S' + (i % 9), 3 + (i % 10)));
  const p = buildReelPool([...big, ...old], NOW);
  assert.ok(!p.some((s) => s.id.startsWith('id10')));
});
test('dedupes by image and by overlapping title', () => {
  const a = mk(1, 'A', 1, { text: 'Senate passes sweeping border security bill after long debate' });
  const b = mk(2, 'B', 2, { text: 'Senate passes sweeping border security bill after debate', image: 'https://img.test/other.jpg' });
  const c = mk(3, 'C', 3, { image: a.image });
  assert.equal(buildReelPool([a, b, c], NOW).length, 1);
});
test('caps pool and per-source and avoids neighbours from same source', () => {
  const items = Array.from({ length: 120 }, (_, i) => mk(i, 'S' + (i % 12), 1 + (i % 5)));
  const pool = buildReelPool(items, NOW);
  assert.ok(pool.length <= MAX_POOL);
  for (let i = 1; i < pool.length; i++) assert.notEqual(pool[i].source, pool[i - 1].source);
  const perSrc = new Map<string, number>();
  pool.forEach((p) => perSrc.set(p.source, (perSrc.get(p.source) ?? 0) + 1));
  for (const n of perSrc.values()) assert.ok(n <= 8);
});
test('video flag becomes kind video', () => {
  assert.equal(buildReelPool([mk(1, 'A', 1, { video: true })], NOW)[0].kind, 'video');
});
test('maxAgeMs and minPool widen the window (Substack)', () => {
  const week = Array.from({ length: 10 }, (_, i) => mk(300 + i, 'P' + i, 24 * (3 + (i % 4))));
  assert.equal(buildReelPool(week, NOW).length, 0, 'default 48 h window drops them');
  assert.equal(buildReelPool(week, NOW, { maxAgeMs: 7 * 24 * H, minPool: MAX_POOL }).length, 10);
  assert.equal(buildReelPool(week, NOW, { maxAgeMs: 4 * 24 * H, minPool: MAX_POOL }).length, 6, 'older than 4 d still dropped');
});
test('firstGoodIndex skips bad pictures and wraps; -1 when all bad', () => {
  const s = buildReelPool(Array.from({ length: 4 }, (_, i) => mk(400 + i, 'Q' + i, 1)), NOW);
  assert.equal(firstGoodIndex(s, 1, {}), 1);
  assert.equal(firstGoodIndex(s, 1, { [s[1].id]: true }), 2);
  assert.equal(firstGoodIndex(s, 3, { [s[3].id]: true, [s[0].id]: true }), 1);
  assert.equal(firstGoodIndex(s, 0, Object.fromEntries(s.map((x) => [x.id, true]))), -1);
  assert.equal(firstGoodIndex([], 0, {}), -1);
  // two bad in a row: current and the one after it are both skipped, in one step, and the next-ahead lookup skips them too
  const two = { [s[1].id]: true, [s[2].id]: true };
  assert.equal(firstGoodIndex(s, 1, two), 3);
  assert.equal(firstGoodIndex(s, 4, two), 0, 'start past the end wraps');
  assert.equal(firstGoodIndex(s, 3 + 1, { ...two, [s[0].id]: true }), 3);
});
test('ageLabel', () => {
  assert.equal(ageLabel(NOW - 30_000, NOW), 'just now');
  assert.equal(ageLabel(NOW - 5 * 60_000, NOW), '5 min ago');
  assert.equal(ageLabel(NOW - 3 * H, NOW), '3 h ago');
  assert.equal(ageLabel(NOW - 30 * H, NOW), '1 d ago');
});
test('reelStep keeps pool frozen mid-lap, swaps at lap boundary, resumes by count', () => {
  const p1 = buildReelPool(Array.from({ length: 4 }, (_, i) => mk(i, 'S' + i, 1)), NOW);
  const p2 = buildReelPool(Array.from({ length: 6 }, (_, i) => mk(50 + i, 'T' + i, 1)), NOW);
  let r = reelStep(null, p1, 100);
  assert.equal(r.state.frozen.length, 4);
  r = reelStep(r.state, p2, 102);
  assert.equal(r.state.frozen.length, 4, 'no swap mid-lap');
  r = reelStep(r.state, p2, 104);
  assert.equal(r.state.frozen.length, 6, 'swap at boundary');
  assert.equal(r.index, 104 % 6);
  const e = reelStep(null, [], 7);
  assert.equal(e.index, 0);
});
