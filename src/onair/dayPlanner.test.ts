import assert from 'node:assert/strict';
import { denverMs, denverParts, weekdayOfDateKey } from './denverClock';
import { WEEKDAY_SPECIALTY, specialtyFor } from './weekdayRotation';
import { musicTracks, musicGenreIds } from './musicLibrary';
import { planDay, summarizeDay, formatDayPlan, chooseCut, estimateShow, SLIDE_EARLY_SEC, SLIDE_LATE_SEC, OVERNIGHT_MIN_SONG_SEC, RUSH_PIN_TIMES, type DayInputs, type TalkShow, type Clip } from './dayPlanner';

const MIN = 60;
const mk = (id: string, min: number, kind: 'standard' | 'alex-jones' = 'standard'): TalkShow => ({ id, name: id, kind, episode: { id: id + '-ep', title: 'ep', durationSec: min * 60 } });
const clips = (p: string, n: number, sec: number): Clip[] => Array.from({ length: n }, (_, i) => ({ id: `${p}${i + 1}`, name: `${p} ${i + 1}`, durationSec: sec }));
const LOOP_MIN = [62, 48, 95, 35, 70, 120, 55, 40, 85, 66, 30, 75, 90, 52, 45, 60, 38, 110];
const inputs = (dateKey: string, over: Partial<DayInputs> = {}): DayInputs => ({
  dateKey,
  morningLoop: LOOP_MIN.map((m, i) => mk('show' + (i + 1), m)),
  eveningShows: [mk('aj-live', 180, 'alex-jones'), mk('warroom', 60)],
  specialty: { 'alex-jones-archive': [mk('ajarch', 190, 'alex-jones')], 'coast-to-coast': [mk('coast', 96)], 'long-john-nebel': [mk('nebel', 200)], 'nwo-1969': [mk('nwo', 250)], 'the-quash': [mk('quash1', 12), mk('quash2', 9)] },
  rushSlots: clips('rush', 5, 37 * MIN), paulHarvey: clips('ph', 3, 240), news: clips('news', 3, 300),
  music: { tracks: musicTracks, genres: new Set(musicGenreIds) },
  ...over,
});

// 1. Denver clock: DST-safe round trips (spring forward 2027-03-14, fall back 2026-11-01)
for (const d of ['2026-11-01', '2026-11-29', '2027-03-14', '2027-03-15', '2027-07-04']) {
  for (const h of [0, 5, 7, 18, 23]) {
    const ms = denverMs(d, h, 30);
    const p = denverParts(ms);
    assert.equal(p.dateKey, d); assert.equal(p.hour, h); assert.equal(p.minute, 30);
  }
}
assert.equal(denverMs('2026-11-29', 5) - denverMs('2026-11-29', 4), 3600_000);
assert.equal(denverMs('2026-11-01', 5) - denverMs('2026-10-31', 5), 25 * 3600_000); // 25-hour day (fall back, Nov 1 02:00)
assert.equal(denverMs('2027-03-14', 5) - denverMs('2027-03-13', 5), 23 * 3600_000); // 23-hour day (spring forward, Mar 14 02:00)
assert.equal(weekdayOfDateKey('2026-11-29'), 0); // Sunday
assert.equal(weekdayOfDateKey('2026-11-30'), 1);

// 2. Weekday rotation
assert.equal(specialtyFor(0), 'the-quash');
assert.equal(specialtyFor(1), 'coast-to-coast'); assert.equal(specialtyFor(4), 'coast-to-coast');
assert.equal(specialtyFor(2), 'alex-jones-archive'); assert.equal(specialtyFor(5), 'alex-jones-archive');
assert.equal(specialtyFor(3), 'long-john-nebel'); assert.equal(specialtyFor(6), 'nwo-1969');
assert.equal(Object.keys(WEEKDAY_SPECIALTY).length, 7);

// 3. chooseCut: full / boundary / cut-in
{
  const show = mk('x', 90, 'standard');
  const t0 = denverMs('2026-12-01', 9);
  const est = estimateShow(show, 0, t0);
  assert.equal(chooseCut(est, est.endMs, 0, 90 * MIN).kind, 'full');                  // pin after the end
  assert.equal(chooseCut(est, est.endMs - 10 * MIN * 1000, 0, 90 * MIN).kind, 'full'); // ends within the late window
  const b = est.boundaries[1];
  const c = chooseCut(est, b.tMs + 2 * MIN * 1000, 0, 90 * MIN);
  assert.deepEqual(c, { kind: 'boundary', stopAfterBreaks: 2 });                       // a break lands inside the window
  const mid = est.talk[1];
  const c2 = chooseCut(est, mid.fromMs + 5 * MIN * 1000 + 1000, 0, 90 * MIN);          // far from any break
  assert.equal(c2.kind === 'cut-in' || c2.kind === 'boundary', true);
}

// 4. Whole-day invariants over several weekdays, DST days and both Sunday (music fill) and a full-specialty day
const DAYS = ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-10-31', '2027-03-13'];
for (const d of DAYS) {
  const plan = planDay(inputs(d));
  const e = plan.entries;
  assert.ok(e.length > 100, `${d}: plan too short`);
  assert.equal(e[0].startMs, denverMs(d, 5), `${d}: starts 05:00 Denver`);
  for (let i = 1; i < e.length; i++) assert.equal(e[i].startMs, e[i - 1].endMs, `${d}: gap or overlap at entry ${i}`);
  assert.ok(e.every((x) => x.endMs > x.startMs), `${d}: zero-length entry`);
  const end = e[e.length - 1].endMs;
  assert.ok(end >= plan.endMs - SLIDE_EARLY_SEC * 1000 - 60_000 && end <= plan.endMs + 20 * MIN * 1000, `${d}: ends near 05:00 (got ${(end - plan.endMs) / 60000} min)`);
  // Rush: five slots, each inside the soft-slide window
  const rush = plan.slides.filter((s) => s.label.startsWith('Rush'));
  assert.equal(rush.length, RUSH_PIN_TIMES.length, `${d}: five Rush slots`);
  for (const r of rush) assert.ok(r.slideSec >= -SLIDE_EARLY_SEC && r.slideSec <= SLIDE_LATE_SEC, `${d}: ${r.label} slid ${r.slideSec}s`);
  assert.equal(e.filter((x) => x.role === 'rush-on-this-day').length, 5);
  // Daypart changes inside the window
  for (const s of plan.slides.filter((x) => x.label.startsWith('Evening') || x.label.startsWith('Overnight'))) assert.ok(s.slideSec >= -SLIDE_EARLY_SEC && s.slideSec <= SLIDE_LATE_SEC, `${d}: ${s.label} slid ${s.slideSec}s`);
  // Phases in order
  const order = e.map((x) => x.phase).filter((p, i, a) => i === 0 || p !== a[i - 1]);
  assert.deepEqual(order, ['morning', 'evening', 'overnight']);
  // Resume correctness: for each show, talk ranges never overlap and only move forward
  const lastTo: Record<string, number> = {};
  for (const x of e.filter((y) => y.kind === 'talk')) {
    const id = x.showId as string;
    assert.ok((x.fromSec as number) >= (lastTo[id] ?? 0) - 0.001, `${d}: ${id} replays talk at ${x.fromSec}`);
    assert.ok((x.toSec as number) > (x.fromSec as number));
    lastTo[id] = x.toSec as number;
  }
  // Overnight cycles: every full cycle has at least 42 minutes of songs before its Paul Harvey clip
  const night = e.filter((x) => x.phase === 'overnight');
  let songSec = 0; let cycles = 0;
  for (const x of night) {
    if (x.kind === 'music') songSec += (x.endMs - x.startMs) / 1000;
    if (x.role === 'paul-harvey') { assert.ok(songSec >= OVERNIGHT_MIN_SONG_SEC - 1 || x.startMs > plan.endMs - 15 * MIN * 1000, `${d}: overnight cycle only ${songSec}s of songs`); songSec = 0; cycles++; }
  }
  assert.ok(cycles >= 5, `${d}: expected several overnight cycles, got ${cycles}`);
  // No song replays inside the 3-hour cooldown unless the break says a rule was relaxed
  // (The picker checks the cooldown at the start of a break, against each song's real end time, so the test does the same.)
  const dur = new Map(musicTracks.map((t) => [t.id, t.durationSec as number]));
  const lastPlay = new Map<string, number>();
  for (const x of e.filter((y) => y.kind === 'music' && y.tracks)) {
    let off = x.startMs;
    for (const id of x.tracks as string[]) {
      const prev = lastPlay.get(id);
      if (prev !== undefined && x.startMs - prev < 3 * 3600_000) assert.ok((x.relaxed ?? []).includes('cooldown'), `${d}: ${id} replayed inside 3 h without a cooldown flag`);
      off += (dur.get(id) as number) * 1000;
      lastPlay.set(id, off);
    }
  }
  // Explicit songs only 22:00-05:00 (library flags are null today, so this holds trivially; it guards later data)
  const byId = new Map(musicTracks.map((t) => [t.id, t]));
  for (const x of e.filter((y) => y.kind === 'music')) for (const id of x.tracks ?? []) if (byId.get(id)?.explicit === true) assert.ok(denverParts(x.startMs).hour >= 22 || denverParts(x.startMs).hour < 5);
}

// 5. Weekday specialty reaches the evening queue (Sunday = Quash, music fills the rest)
{
  const sun = planDay(inputs('2026-11-29', { eveningShows: [mk('aj-live', 60, 'alex-jones')] }));
  assert.equal(sun.specialty, 'the-quash');
  assert.ok(sun.entries.some((x) => x.showId === 'quash1'), 'Sunday plays The Quash');
  assert.ok(sun.entries.some((x) => x.role === 'bridge'), 'Sunday evening is filled with music');
  const tue = planDay(inputs('2026-12-01', { eveningShows: [mk('aj-live', 60, 'alex-jones')] }));
  assert.equal(tue.specialty, 'alex-jones-archive');
  assert.ok(tue.entries.some((x) => x.showId === 'ajarch'), 'Tuesday plays the Alex Jones archive');
}

// 6. Missing inputs are reported, never silent
{
  const p = planDay(inputs('2026-12-02', { rushSlots: [null, ...clips('rush', 4, 37 * MIN)], paulHarvey: [], news: [] }));
  assert.ok(p.warnings.some((w) => w.includes('Rush slot 1') && w.includes('skipped')));
  assert.ok(p.warnings.some((w) => w.includes('no Paul Harvey')));
  assert.ok(p.warnings.some((w) => w.includes('no news clips')));
  assert.equal(p.entries.filter((x) => x.role === 'rush-on-this-day').length, 4);
  const empty = planDay(inputs('2026-12-02', { morningLoop: [], eveningShows: [], specialty: {} }));
  assert.ok(empty.entries.length > 100 && empty.warnings.some((w) => w.includes('queue ran out')), 'empty queues fall back to music, never silence');
  for (let i = 1; i < empty.entries.length; i++) assert.equal(empty.entries[i].startMs, empty.entries[i - 1].endMs);
}

// 7. Deterministic: same input, same plan; different date or seed, different plan
{
  const a = JSON.stringify(planDay(inputs('2026-12-03')).entries);
  assert.equal(a, JSON.stringify(planDay(inputs('2026-12-03')).entries));
  assert.notEqual(a, JSON.stringify(planDay(inputs('2026-12-03', { seed: 99 })).entries));
}

// 8. Text output and summary
{
  const plan = planDay(inputs('2026-12-01'));
  const text = formatDayPlan(plan);
  assert.ok(text.includes('=== MORNING ===') && text.includes('=== EVENING ===') && text.includes('=== OVERNIGHT ==='));
  const s = summarizeDay(plan);
  assert.ok(s.talkMin > 300 && s.musicMin > 200 && s.songsPlayed > 100);
}
console.log('dayPlanner.test.ts: all checks passed');
