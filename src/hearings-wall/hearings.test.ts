import assert from 'node:assert/strict';
import { MAX_CLIP_SEC, parseHearingsJson } from './data';
import { filterClips, filtersActive, NO_FILTERS, outletCounts, topicCounts } from './filters';
import { hearingOrder, newestOrder, recencyWeight, HALF_LIFE_DAYS, COOLDOWN_MS } from './picker';
import { OTHER_TOPIC, topicOf } from './topic';
import type { HearingClip } from './types';

let n = 0; const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name); };
const NOW = Date.parse('2026-12-05T12:00:00Z');
const day = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
const vid = (i: number) => `vid${String(i).padStart(8, '0')}`;      // 11 chars
let seq = 0;
const mk = (outlet: string, title: string, ageDays: number | null, extra: Partial<HearingClip> = {}): HearingClip => { const v = vid(++seq); return { id: v, vid: v, title, outlet, published: ageDays === null ? null : day(ageDays), dur: 120, short: false, live: false, ...extra }; };
const lcg = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

t('vid helper is 11 chars', () => assert.equal(vid(1).length, 11));

// ---- parse
const row = (o: Record<string, unknown>) => ({ vid: 'abcdefghijk', title: 'Senate hearing', outlet: 'CNN', published: '2026-12-04', dur: 90, short: false, live: false, embed_verified: true, ...o });
t('parse: good row kept', () => { const r = parseHearingsJson(JSON.stringify([row({})])); assert.equal(r.error, null); assert.equal(r.clips.length, 1); assert.equal(r.clips[0].id, 'abcdefghijk'); });
t('parse: drops bad id, dup, over 12 min, zero length, not embeddable, no outlet/title', () => {
  const r = parseHearingsJson(JSON.stringify([row({}), row({ vid: 'short' }), row({}), row({ vid: 'bbbbbbbbbbb', dur: MAX_CLIP_SEC + 1 }), row({ vid: 'ccccccccccc', dur: 0 }),
    row({ vid: 'ddddddddddd', embed_verified: false }), row({ vid: 'eeeeeeeeeee', outlet: '' }), row({ vid: 'fffffffffff', title: ' ' })]));
  assert.equal(r.clips.length, 1); assert.equal(r.skipped, 7);
});
t('parse: exactly 12:00 is kept; unknown embed status is kept', () => { const r = parseHearingsJson(JSON.stringify([row({ dur: MAX_CLIP_SEC }), row({ vid: 'bbbbbbbbbbb', embed_verified: null })])); assert.equal(r.clips.length, 2); });
t('parse: live stream needs no duration', () => { const r = parseHearingsJson(JSON.stringify([row({ live: true, dur: 0 })])); assert.equal(r.clips.length, 1); assert.equal(r.clips[0].live, true); });
t('parse: errors are explicit', () => {
  assert.match(parseHearingsJson('<html>').error ?? '', /not valid JSON/);
  assert.match(parseHearingsJson('{}').error ?? '', /must be a list/);
  assert.match(parseHearingsJson('[]').error ?? '', /no playable clips/);
});

// ---- topics + filters
t('topic tags', () => {
  assert.equal(topicOf('Senate Judiciary hearing: Bondi grilled'), 'Judiciary');
  assert.equal(topicOf('Powell testifies on inflation'), 'Economy & finance');
  assert.equal(topicOf('Lawmakers react'), OTHER_TOPIC);
});
const POOL = [mk('CNN', 'Bondi judiciary hearing', 1), mk('CBS News', 'Powell testifies inflation', 2, { short: true, dur: 30 }), mk('CNN', 'Hegseth armed services hearing', 3), mk('Forbes', 'Lawmakers react', 4)];
t('filtersActive: false for NO_FILTERS, true for each kind of filter', () => {
  assert.equal(filtersActive(NO_FILTERS), false);
  assert.equal(filtersActive({ ...NO_FILTERS, offOutlets: new Set(['CNN']) }), true);
  assert.equal(filtersActive({ ...NO_FILTERS, topic: 'Judiciary' }), true);
  assert.equal(filtersActive({ ...NO_FILTERS, length: 'shorts' }), true);
  assert.equal(filtersActive({ ...NO_FILTERS, query: ' cnn ' }), true);
  assert.equal(filtersActive({ ...NO_FILTERS, query: '   ' }), false);
});
t('filters: outlet off, topic, length, query', () => {
  assert.equal(filterClips(POOL, NO_FILTERS).length, 4);
  assert.deepEqual(filterClips(POOL, { ...NO_FILTERS, offOutlets: new Set(['CNN']) }).map((c) => c.outlet), ['CBS News', 'Forbes']);
  assert.equal(filterClips(POOL, { ...NO_FILTERS, topic: 'Judiciary' }).length, 1);
  assert.equal(filterClips(POOL, { ...NO_FILTERS, length: 'shorts' }).length, 1);
  assert.equal(filterClips(POOL, { ...NO_FILTERS, length: 'clips' }).length, 3);
  assert.equal(filterClips(POOL, { ...NO_FILTERS, query: 'hegseth' }).length, 1);
  assert.deepEqual(outletCounts(POOL)[0], ['CNN', 2]);
  assert.ok(topicCounts(POOL).length >= 3);
});

// ---- recency weight
t('recency weight halves every half-life, floors, unknown date is old', () => {
  assert.ok(Math.abs(recencyWeight(mk('A', 'x', 0), NOW) - 1) < 1e-9);
  assert.ok(Math.abs(recencyWeight(mk('A', 'x', HALF_LIFE_DAYS), NOW) - 0.5) < 1e-6);
  assert.equal(recencyWeight(mk('A', 'x', 400), NOW), 0.05);
  assert.equal(recencyWeight(mk('A', 'x', null), NOW), 0.05);
});

// ---- order
const BIG: HearingClip[] = [];
const OUTLETS = ['CNN', 'TIME', 'USA Today', 'ABC News', 'CBS News', 'Forbes', 'Yahoo Finance', 'MS NOW'];
const TITLES = ['Bondi judiciary hearing', 'Powell inflation testimony', 'Hegseth armed services', 'Rubio foreign relations', 'AI hearing big tech', 'Lawmakers react'];
for (let i = 0; i < 160; i++) BIG.push(mk(OUTLETS[i % OUTLETS.length], `${TITLES[(i * 7) % TITLES.length]} ${i}`, i % 20));
const byId = new Map(BIG.map((c) => [c.id, c]));

t('order: every clip exactly once (permutation)', () => { const o = hearingOrder(BIG, { rand: lcg(1), now: NOW }); assert.equal(o.length, BIG.length); assert.equal(new Set(o).size, BIG.length); });
t('order: no outlet back to back', () => { for (const seed of [1, 2, 3]) { const o = hearingOrder(BIG, { rand: lcg(seed), now: NOW }); for (let i = 1; i < o.length; i++) assert.notEqual(byId.get(o[i])!.outlet, byId.get(o[i - 1])!.outlet, `seed ${seed} pos ${i}`); } });
t('order: never 3 same-topic in a row', () => { const o = hearingOrder(BIG, { rand: lcg(4), now: NOW }); for (let i = 2; i < o.length; i++) { const a = topicOf(byId.get(o[i])!.title), b = topicOf(byId.get(o[i - 1])!.title), c = topicOf(byId.get(o[i - 2])!.title); assert.ok(!(a === b && b === c), `pos ${i}`); } });
t('order: leans newest (first quarter is newer on average than last quarter)', () => {
  const age = (id: string) => (NOW - Date.parse(byId.get(id)!.published!)) / 86_400_000;
  let early = 0, late = 0;
  for (const seed of [11, 12, 13, 14, 15]) { const o = hearingOrder(BIG, { rand: lcg(seed), now: NOW }); const q = Math.floor(o.length / 4); early += o.slice(0, q).reduce((s, id) => s + age(id), 0) / q; late += o.slice(-q).reduce((s, id) => s + age(id), 0) / q; }
  assert.ok(early < late, `early ${early} late ${late}`);
});
t('order: cooldown clips go last, firstId goes first', () => {
  const recent = [{ id: BIG[0].id, outlet: BIG[0].outlet, topic: 'x', at: NOW - 3600_000 }];
  const o = hearingOrder(BIG, { rand: lcg(5), now: NOW, recent });
  assert.equal(o[o.length - 1], BIG[0].id);
  const o2 = hearingOrder(BIG, { rand: lcg(5), now: NOW, firstId: BIG[10].id });
  assert.equal(o2[0], BIG[10].id);
  const old = [{ id: BIG[0].id, outlet: BIG[0].outlet, topic: 'x', at: NOW - COOLDOWN_MS - 1000 }];
  assert.notEqual(hearingOrder(BIG, { rand: lcg(5), now: NOW, recent: old }).at(-1), undefined);
});
t('order: the clip right after the last-played one is a different outlet', () => {
  const o = hearingOrder(BIG, { rand: lcg(6), now: NOW, recent: [{ id: 'zzzzzzzzzzz', outlet: BIG[0].outlet, topic: 'x', at: NOW - 10 * COOLDOWN_MS }] });
  assert.notEqual(byId.get(o[0])!.outlet, BIG[0].outlet);
});
t('order: one outlet only still plays everything (rules relax, nothing dropped)', () => {
  const one = Array.from({ length: 6 }, (_, i) => mk('CNN', `Lawmakers react ${i}`, i));
  const o = hearingOrder(one, { rand: lcg(7), now: NOW }); assert.equal(new Set(o).size, 6);
});
t('order: live streams are last in both modes', () => {
  const withLive = [...POOL, mk('C-SPAN', 'Live Senate hearing', 0, { live: true, dur: 0 })];
  const live = withLive[withLive.length - 1].id;
  assert.equal(hearingOrder(withLive, { rand: lcg(8), now: NOW }).at(-1), live);
  assert.equal(newestOrder(withLive).at(-1), live);
});
t('newest: strictly newest first', () => { const o = newestOrder(POOL); assert.deepEqual(o.map((id) => POOL.find((c) => c.id === id)!.published), [...POOL].map((c) => c.published).sort().reverse()); });
t('order: empty list', () => { assert.deepEqual(hearingOrder([], { now: NOW }), []); assert.deepEqual(newestOrder([]), []); });

console.log(`${n} hearings tests passed`);
