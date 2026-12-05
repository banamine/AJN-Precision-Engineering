import assert from 'node:assert/strict';
import test from 'node:test';
import { bigPanelAt, EXTRA_CYCLE, type BigPanelChoices } from './bigPanelPlan';

const full: BigPanelChoices = { story: 'On this day', lineup: "Today's lineup", weather: 'Weather', board: ['Digest', 'Station ID card', 'Clock card'], areas: ['Fresh on AJN', 'New in Podcasts', 'On the radio', 'Music library'] };
const run = (c: BigPanelChoices, n: number): string[] => Array.from({ length: n }, (_, i) => bigPanelAt(i, c) as string);
const count = (xs: string[]): Record<string, number> => xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});

test('with stories: every other turn is a story, the rest follow the extras cycle', () => {
  const r = run(full, 24);
  r.forEach((t, i) => { if (i % 2 === 0) assert.equal(t, 'On this day'); else assert.notEqual(t, 'On this day'); });
  assert.deepEqual(r.filter((_, i) => i % 2 === 1).slice(0, 6), ["Today's lineup", 'Weather', 'Fresh on AJN', 'Digest', 'New in Podcasts', 'Weather']);
});

test('even distribution over a long run: stories half; lineup, weather, other-app panels and board cards each get a steady share', () => {
  const c = count(run(full, 12 * 20));   // 20 full rounds of 12 turns
  assert.equal(c['On this day'], 120);
  assert.equal(c["Today's lineup"], 20);
  assert.equal(c['Weather'], 40);
  const areaTotal = ['Fresh on AJN', 'New in Podcasts', 'On the radio', 'Music library'].reduce((n, a) => n + (c[a] ?? 0), 0);
  assert.equal(areaTotal, 40);
  for (const a of ['Fresh on AJN', 'New in Podcasts', 'On the radio', 'Music library']) assert.equal(c[a], 10, a);   // every area equally often
  const boardTotal = ['Digest', 'Station ID card', 'Clock card'].reduce((n, a) => n + (c[a] ?? 0), 0);
  assert.equal(boardTotal, 20);
  for (const b of ['Digest', 'Station ID card', 'Clock card']) assert.ok(c[b] >= 6 && c[b] <= 7, b);
});

test('no kind runs back to back and no panel repeats the turn right after itself', () => {
  const r = run(full, 240);
  for (let i = 1; i < r.length; i++) assert.notEqual(r[i], r[i - 1], `turn ${i}`);
  // the same other-app panel is never closer than 4 appearances apart
  const areas = new Set(full.areas); const seen = r.filter((t) => areas.has(t));
  for (let i = 4; i < seen.length; i++) assert.notEqual(seen[i], seen[i - 1]); 
});

test('a missing group is skipped, the rest keep their even rhythm', () => {
  const noAreas = run({ ...full, areas: [] }, 40);
  assert.ok(!noAreas.some((t) => ['Fresh on AJN', 'New in Podcasts', 'On the radio', 'Music library'].includes(t)));
  assert.deepEqual(noAreas.filter((_, i) => i % 2 === 1).slice(0, 4), ["Today's lineup", 'Weather', 'Digest', 'Weather']);
  const onlyAreas = run({ story: null, lineup: null, weather: null, board: [], areas: ['A', 'B'] }, 6);
  assert.deepEqual(onlyAreas, ['A', 'B', 'A', 'B', 'A', 'B']);
  assert.equal(bigPanelAt(3, { story: null, lineup: null, weather: null, board: [], areas: [] }), undefined);
  assert.equal(bigPanelAt(3, { story: 'On this day', lineup: null, weather: null, board: [], areas: [] }), 'On this day');
});

test('without stories every turn is an extra, same order', () => {
  const r = run({ ...full, story: null }, 6);
  assert.deepEqual(r, ["Today's lineup", 'Weather', 'Fresh on AJN', 'Digest', 'New in Podcasts', 'Weather']);
  assert.equal(EXTRA_CYCLE.length, 6);
});

test('negative or huge step numbers never throw', () => {
  assert.ok(bigPanelAt(-3, full)); assert.ok(bigPanelAt(10_000_001, full));
});
