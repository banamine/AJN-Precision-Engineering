import test from 'node:test';
import assert from 'node:assert/strict';
import { slotCap, weightsFor, buildSlotTable, bigSlotAt, SLOT_MS, CYCLE_SLOTS, type Availability } from './bigPanelTable.ts';

const all: Availability = { substack: true, library: true, digest: true, lineup: true, weather: true };
const b1: Availability = { ...all, substack: false };
const count = (t: string[], k: string) => t.filter((x) => x === k).length;

test('Build 1 weights 9/6/3/2', () => {
  const w = weightsFor(b1);
  assert.deepEqual(w, { substack: 0, library: 9, digest: 6, lineup: 3, weather: 2 });
});
test('Build 2 weights 7/6/4/2/1', () => {
  assert.deepEqual(weightsFor(all), { substack: 7, library: 6, digest: 4, lineup: 2, weather: 1 });
});
test('weights always sum to 20', () => {
  const kinds = ['substack', 'library', 'digest', 'lineup', 'weather'] as const;
  for (let m = 1; m < 32; m++) {
    const a = {} as Availability; kinds.forEach((k, i) => (a[k] = !!(m & (1 << i))));
    const w = weightsFor(a);
    assert.equal(Object.values(w).reduce((s, x) => s + x, 0), CYCLE_SLOTS);
    for (const k of kinds) if (!a[k]) assert.equal(w[k], 0);
  }
});
test('table has right counts and spreads the heaviest kind', () => {
  const t = buildSlotTable(weightsFor(b1));
  assert.equal(t.length, 20);
  assert.equal(count(t, 'library'), 9);
  assert.equal(count(t, 'digest'), 6);
  let run = 0, maxRun = 0;
  for (const k of t) { run = k === 'library' ? run + 1 : 0; maxRun = Math.max(maxRun, run); }
  assert.ok(maxRun <= 2, 'library never 3 in a row');
});
test('empty availability gives empty frame', () => {
  const none = { substack: false, library: false, digest: false, lineup: false, weather: false };
  assert.equal(bigSlotAt(123456, none).kind, null);
});
test('slot timing and turnsBefore advance by one per own-kind slot', () => {
  const base = 1_000 * SLOT_MS;
  const t = buildSlotTable(weightsFor(b1));
  let lib = -1;
  for (let i = 0; i < 60; i++) {
    const s = bigSlotAt(base + i * SLOT_MS + 5000, b1);
    assert.equal(s.startMs, base + i * SLOT_MS);
    assert.equal(s.withinMs, 5000);
    if (s.kind === 'library') {
      if (lib >= 0) assert.equal(s.turnsBefore, lib + 1);
      lib = s.turnsBefore;
    }
  }
  assert.equal(t.length, 20);
});

const sum = (w: Record<string, number>) => Object.values(w).reduce((s, x) => s + x, 0);
test('healthy pools keep 7/6/4/2/1 (Substack stays heaviest)', () => {
  assert.deepEqual(weightsFor(all, { substack: 60, digest: 60 }), { substack: 7, library: 6, digest: 4, lineup: 2, weather: 1 });
});
test('thin Substack gives slots to Digest first', () => {
  assert.equal(slotCap(8), 1);
  assert.deepEqual(weightsFor(all, { substack: 8, digest: 60 }), { substack: 1, library: 6, digest: 10, lineup: 2, weather: 1 });
  assert.deepEqual(weightsFor(all, { substack: 15, digest: 60 }), { substack: 3, library: 6, digest: 8, lineup: 2, weather: 1 });
});
test('both pools thin: extra slots go to the Library, never lost', () => {
  const w = weightsFor(all, { substack: 4, digest: 4 });
  assert.equal(sum(w), 20); assert.equal(w.substack, 1); assert.equal(w.digest, 1);
  assert.ok(w.library > 6);
});
test('pool sizes never break the 20-slot total or starve a kind that has pictures', () => {
  for (const s of [0, 1, 3, 8, 15, 40, 60]) for (const d of [0, 1, 3, 8, 15, 40, 60]) {
    const a: Availability = { ...all, substack: s > 0, digest: d > 0 };
    const w = weightsFor(a, { substack: s, digest: d });
    assert.equal(sum(w), 20, `s=${s} d=${d}`);
    if (s > 0) assert.ok(w.substack >= 1); else assert.equal(w.substack, 0);
    if (d > 0) assert.ok(w.digest >= 1); else assert.equal(w.digest, 0);
    assert.equal(buildSlotTable(w).length, 20);
  }
});
test('Substack empty: Digest keeps its own share plus the rescale (no pool cap needed when large)', () => {
  const w = weightsFor({ ...all, substack: false }, { digest: 60 });
  assert.deepEqual(w, { substack: 0, library: 9, digest: 6, lineup: 3, weather: 2 });
});
test('repeat threshold: 2 views per picture per lap (7 slots need 35 pictures, 3 slots need 15)', () => {
  assert.equal(slotCap(35), 7); assert.equal(slotCap(30), 6);
  assert.equal(slotCap(34), 6);
  assert.equal(slotCap(15), 3); assert.equal(slotCap(14), 2); assert.equal(slotCap(1), 1);
});
