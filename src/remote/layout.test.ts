// Run: npx tsx src/remote/layout.test.ts
import assert from 'node:assert/strict';
import { defaultLayout, validateLayout, resolveCollisions, findFirstFreeCell, cellsOverlap, cloneLayout, TUNE_DESTINATIONS, GO_DESTINATIONS, type RemoteBtn } from './layout';

const d = defaultLayout();
assert.equal(validateLayout(d), null, 'default layout is valid');
assert.equal(d.filter((b) => !b.hidden).every((a, i, l) => l.every((b, j) => i === j || !cellsOverlap(a, b))), true, 'default layout has no overlaps');
assert.equal(TUNE_DESTINATIONS.length, 12); assert.ok(GO_DESTINATIONS.some((g) => g.target === '#tv-guide'));

const bad = (mut: (l: RemoteBtn[]) => void, re: RegExp, name: string) => { const l = cloneLayout(d); mut(l); const e = validateLayout(l); assert.ok(e && re.test(e), `${name}: got ${e}`); };
bad((l) => { (l[3] as unknown as { action: string }).action = 'link'; }, /links are not allowed/, 'link kind');
bad((l) => { l[3].target = 'https://evil.example'; }, /not an allowed page/, 'bad go target');
bad((l) => { const b = l.find((x) => x.action === 'tune'); if (b) b.target = 'wall:nope'; }, /not an allowed station/, 'bad tune target');
bad((l) => { l[1].id = l[0].id; }, /Duplicate id/, 'duplicate id');
bad((l) => { l[3].label = 'x'.repeat(21); }, /label of 1 to 20/, 'long label');
bad((l) => { l[3].col = 6; l[3].w = 2; }, /outside the 6-column grid/, 'outside grid');
bad((l) => { l[3].col = l[4].col; l[3].row = l[4].row; }, /overlaps/, 'overlap');
bad((l) => { const m = l.find((x) => x.action === 'menu'); if (m?.menuItems) for (let i = 0; i < 7; i++) m.menuItems.push({ label: 'x', action: 'go', target: 'home' }); }, /0 to 6 items/, 'menu too long');
bad((l) => { l[3].key = 'r'; }, /not R, E or F/, 'reserved key');
bad((l) => { const w = l.find((x) => x.key === '1'); const o = l.find((x) => x.key === '2'); if (w && o) o.key = '1'; }, /used by both/, 'shortcut clash');
bad((l) => { const s = l.find((x) => x.target === 'dpad'); if (s) { s.w = 1; s.h = 1; } }, /must stay 2x2/, 'system resize');
bad((l) => { l[3].hidden = true; }, /only system controls/, 'hide non-system');
assert.ok(validateLayout('nope')); assert.ok(validateLayout([]));

// swap of equal sizes trades places
{ const l = cloneLayout(d); const a = l.find((x) => x.id === 'b_w1')!; const b = l.find((x) => x.id === 'b_w2')!; const old = { col: a.col, row: a.row }; a.col = b.col; a.row = b.row; resolveCollisions(l, a, old);
  assert.deepEqual([b.col, b.row], [old.col, old.row]); assert.equal(validateLayout(l), null); }
// a displaced key goes to the first free cell, never overlapping
{ const l = cloneLayout(d); const dp = l.find((x) => x.id === 'sys_dpad')!; const old = { col: dp.col, row: dp.row }; dp.col = 1; dp.row = 2; resolveCollisions(l, dp, old); assert.equal(validateLayout(l), null); }
assert.deepEqual(findFirstFreeCell(1, 1, d, null) && Object.keys(findFirstFreeCell(1, 1, d, null)!), ['col', 'row']);
console.log('remote layout tests passed');
