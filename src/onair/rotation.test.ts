// Run: npx tsx src/onair/rotation.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rotatedPool, shuffledPool, daysBeforeRepeat } from './rotation';

const pool = Array.from({ length: 181 }, (_, i) => ({ src: `file-${String(i).padStart(3, '0')}.mp3` }));
test('same pool, same date: same order on every call (no stored state, so a restart changes nothing)', () => {
  assert.deepEqual(rotatedPool(pool, 'harvey', '2026-12-14', 30), rotatedPool([...pool].reverse(), 'harvey', '2026-12-14', 30));
});
test('the next day starts perDay places further on and nothing repeats until the pool is used up', () => {
  const a = rotatedPool(pool, 'harvey', '2026-12-14', 30); const b = rotatedPool(pool, 'harvey', '2026-12-15', 30);
  assert.equal(b[0].src, a[30].src);
  const seen = new Set<string>();
  for (let d = 14; d < 14 + 6; d++) { const day = rotatedPool(pool, 'harvey', `2026-12-${d}`, 30).slice(0, 30); for (const c of day) { assert.ok(!seen.has(c.src), `${c.src} repeated within 6 days`); seen.add(c.src); } }
  assert.equal(daysBeforeRepeat(181, 30), 6);
});
test('different pools shuffle differently; a one-clip pool and an empty pool are fine', () => {
  assert.notDeepEqual(shuffledPool(pool, 'a').map((x) => x.src), shuffledPool(pool, 'b').map((x) => x.src));
  assert.equal(rotatedPool([], 'x', '2026-12-14', 5).length, 0);
  assert.equal(rotatedPool([{ src: 'only' }], 'x', '2026-12-14', 5).length, 1);
});
