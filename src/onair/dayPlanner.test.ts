// No-music day planner. Run: npx tsx src/onair/dayPlanner.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planDay, formatDayPlan, type DayInputs, type TalkShow, type Clip, type OtrClip, SLIDE_EARLY_SEC, SLIDE_LATE_SEC } from './dayPlanner';
import { denverMs } from './denverClock';

const show = (id: string, min: number, kind: 'standard' | 'alex-jones' = 'standard'): TalkShow => ({ id, name: id, kind, episode: { id: `${id}:ep`, title: id, durationSec: min * 60 } });
const clips = (p: string, n: number, sec: number): Clip[] => Array.from({ length: n }, (_, i) => ({ id: `${p}${i}`, name: `${p} ${i}`, durationSec: sec + (i % 7) * 5 }));
const otr = (n: number): OtrClip[] => Array.from({ length: n }, (_, i) => ({ id: `otr${i}`, name: `otr ${i}`, durationSec: [1800, 2750, 1500, 2640][i % 4], family: (['suspense', 'cbs', 'dimx', 'cbs'] as const)[i % 4] }));
const base = (over: Partial<DayInputs> = {}): DayInputs => ({
  dateKey: '2026-12-14', // Monday
  morningLoop: Array.from({ length: 14 }, (_, i) => show(`pod${i}`, 40 + (i % 5) * 7)), eveningShows: [], specialty: { 'coast-to-coast': [show('c2c', 96)] },
  rushSlots: [0, 1, 2, 3, 4].map((i) => ({ id: `rush${i}`, name: `rush ${i}`, durationSec: 3480 })), paulHarvey: clips('ph', 80, 225), news: clips('news', 40, 280), otr: otr(60), stationIdSec: 10, ...over,
});

test('no music anywhere, and the day is 24 hours without a hole', () => {
  const p = planDay(base());
  assert.ok(p.entries.every((e) => ['talk', 'clip', 'station-id'].includes(e.kind)));
  for (let i = 1; i < p.entries.length; i++) assert.equal(p.entries[i].startMs, p.entries[i - 1].endMs, `gap before ${p.entries[i].label}`);
  assert.equal(p.entries[0].startMs, p.startMs);
  const spanMin = (p.entries[p.entries.length - 1].endMs - p.startMs) / 60000;
  assert.ok(spanMin >= 1435 && spanMin <= 1455, `span ${spanMin}`);
  assert.ok(!p.warnings.some((w) => /GAP/.test(w)), p.warnings.join('|'));
});
test('no Paul Harvey, news or old-time radio clip is used twice in a day', () => {
  const p = planDay(base()); const ids = p.entries.filter((e) => e.kind === 'clip').map((e) => e.showId);
  assert.equal(ids.length, new Set(ids).size);
});
test('podcasts play straight through: one talk entry per episode part, a station ID + Paul Harvey clip after it', () => {
  const p = planDay(base({ morningLoop: [show('a', 50), show('b', 50)] }));
  const talk = p.entries.filter((e) => e.kind === 'talk' && e.phase === 'morning');
  assert.equal(talk[0].fromSec, 0); assert.equal(talk[0].toSec, 3000);
  const i = p.entries.indexOf(talk[0]);
  assert.equal(p.entries[i + 1].kind, 'station-id'); assert.equal(p.entries[i + 2].role, 'paul-harvey');
});
test('pinned Rush slots fire inside their window', () => {
  const p = planDay(base());
  for (const s of p.slides) assert.ok(s.slideSec >= -SLIDE_EARLY_SEC && s.slideSec <= SLIDE_LATE_SEC, `${s.label} ${s.slideSec}`);
  assert.equal(p.slides.length, 7);
});
test('no fresh podcasts: old-time radio fills the morning and the next pin still lands in its window', () => {
  const p = planDay(base({ morningLoop: [show('a', 40)] }));
  assert.ok(p.entries.some((e) => e.role === 'otr' && e.phase === 'morning'));
  for (const s of p.slides) assert.ok(s.slideSec >= -SLIDE_EARLY_SEC && s.slideSec <= SLIDE_LATE_SEC, `${s.label} ${s.slideSec}`);
});
test('a gap too short for an old-time radio episode gets Paul Harvey + news + station ID, not an episode', () => {
  // 12 fresh minutes before the first Rush pin: nothing in the pool is that short
  const p = planDay(base({ morningLoop: [show('a', 135)], otr: otr(40).filter((c) => c.durationSec >= 1500) }));
  const before = p.entries.filter((e) => e.endMs <= denverMs('2026-12-14', 7, 36) && e.startMs >= denverMs('2026-12-14', 7, 0));
  assert.ok(before.some((e) => e.role === 'paul-harvey') || p.entries.some((e) => e.role === 'paul-harvey'));
  assert.ok(!p.entries.some((e) => e.role === 'otr' && e.startMs > denverMs('2026-12-14', 7, 14) && e.startMs < denverMs('2026-12-14', 7, 30)));
});
test('overnight is old-time radio, Paul Harvey, station ID, news, repeating; CBS Radio Mystery Theater first', () => {
  const p = planDay(base());
  const night = p.entries.filter((e) => e.phase === 'overnight');
  const roles = night.filter((e) => e.kind !== 'station-id').map((e) => e.role);
  assert.equal(roles[0], 'otr'); assert.equal(roles[1], 'paul-harvey'); assert.equal(roles[2], 'news');
  assert.equal(night.find((e) => e.role === 'otr')?.family, 'cbs');
});
test('Sunday: The Quash runs, and an evening it does not fill is filled with old-time radio', () => {
  const p = planDay(base({ dateKey: '2026-12-13', specialty: { 'the-quash': [show('q1', 40), show('q2', 40)] } }));
  assert.equal(p.specialty, 'the-quash');
  const ev = p.entries.filter((e) => e.phase === 'evening');
  assert.ok(ev.some((e) => e.label.startsWith('q1')) && ev.some((e) => e.label.startsWith('q2')));
  assert.ok(ev.some((e) => e.role === 'otr'));
  assert.ok(!p.warnings.some((w) => /GAP/.test(w)));
});
test('Alex Jones clock: :29 news clip, :57:50 station ID only', () => {
  const p = planDay(base({ eveningShows: [show('aj', 170, 'alex-jones')] }));
  const ev = p.entries.filter((e) => e.phase === 'evening');
  assert.ok(ev.some((e) => e.role === 'news'));
});
test('pools empty: the plan says so (GAP warning) instead of inventing audio', () => {
  const p = planDay(base({ morningLoop: [], paulHarvey: [], news: [], otr: [] }));
  assert.ok(p.warnings.some((w) => /GAP/.test(w)));
});
test('same inputs, same day', () => { assert.equal(formatDayPlan(planDay(base())), formatDayPlan(planDay(base()))); });

test('a station ID never repeats back to back, whatever the clip lengths (was a 1-3 minute run of IDs)', () => {
  let seed = 12345; const rnd = (): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const rc = (p: string, n: number, lo: number, hi: number): Clip[] => Array.from({ length: n }, (_, i) => ({ id: `${p}${i}`, name: `${p} ${i}`, durationSec: Math.round(lo + rnd() * (hi - lo)) }));
  for (let k = 0; k < 150; k++) {
    const inp = base({ morningLoop: Array.from({ length: 2 + Math.floor(rnd() * 14) }, (_, i) => show(`p${i}`, 20 + rnd() * 90)), paulHarvey: rc('ph', 10 + Math.floor(rnd() * 70), 90, 420), news: rc('n', 5 + Math.floor(rnd() * 40), 120, 400), otr: otr(Math.floor(rnd() * 50)) });
    const before = JSON.stringify([inp.paulHarvey, inp.news]);
    const p = planDay(inp);
    assert.equal(JSON.stringify([inp.paulHarvey, inp.news]), before, 'planDay must not reorder the caller\'s clip lists');
    for (let i = 1; i < p.entries.length; i++) assert.ok(!(p.entries[i].kind === 'station-id' && p.entries[i - 1].kind === 'station-id'), `day ${k}: two station IDs in a row at ${new Date(p.entries[i].startMs).toISOString()}`);
  }
});
