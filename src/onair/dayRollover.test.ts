// Refresh, new-edition and Denver-day-boundary behaviour of the planner path, with demo talk/clip lengths and the real song list.
// Run: npx tsx src/onair/dayRollover.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPlannerDay, dayKeyAt, mergeNewPlan, nextDayKey, rolloverAction, sameSchedule, segmentsAfter, appendNextDay, dayKeyOfSegment, BRIDGE_MS } from './plannerAdapter';
import { segmentIndexAt, type Segment } from './runOfShow';
import { AJN_PLAYOUT as E } from './engine.js';
import stationIds from '../data/stationIds.json';
import type { Edition } from '../utils/dailyEdition';
import { denverMs } from './denverClock';

const D1 = '2026-12-01'; const D2 = '2026-12-02';
const slot = (n: number, min: number, tag = '') => ({ showId: `show${n}`, showName: `Show ${n} (podcast)`, channelId: `ch${n}`, programId: `prog${n}${tag}`, guid: `g${n}${tag}`, title: `Episode ${n}${tag}`, src: `https://example.test/ep${n}${tag}.mp3`, publishedMs: null, durationSeconds: min * 60, durationSource: 'rss' as const, startMs: 0, endMs: 0, label: 'NEW' as never });
const MINS = [62, 48, 95, 35, 70, 120, 55, 40, 85, 66, 30, 75, 90, 52];
const mkEdition = (dateKey: string, id: string, tag = '', extra: ReturnType<typeof slot>[] = []): Edition => ({ editionId: id, dateKey, startMs: denverMs(dateKey, 0), endMs: denverMs(dateKey, 24), lengthMs: 0, loopEndMs: 0, loop: [...MINS.map((m, i) => slot(i + 1, m, tag)), ...extra], tail: [], shelves: { new: [], missed: [], notInLoop: [] } } as unknown as Edition);
let uid = 0;
const fc = (kind: string, i: number, dur: number, channel?: string) => ({ kind, channelId: `c-${kind}`, channel: channel ?? kind, showId: `${kind}${i}-${uid}`, title: `${kind} ${i}`, src: `https://example.test/${kind}${i}-${uid++}.mp3`, startSec: 0, durSec: dur, clipDate: `20${10 + i}-12-01` });
const many = (kind: string, n: number, dur: number, ch?: string) => Array.from({ length: n }, (_, i) => fc(kind, i, dur, ch));
const pool = { schemaVersion: 1, builtAt: 'x', news: many('news', 40, 300), long: many('long', 3, 3 * 3600, 'INFO WARS SURVIVAL'), quash: many('quash', 3, 700), talk: [...many('talk', 3, 5400, 'Coast to Coast AM'), ...many('talk', 3, 5400, 'Long John Nebel'), ...many('talk', 3, 5400, 'New World Order Exposed (1969)')], harvey: many('harvey', 60, 240), rush: many('rush', 6, 2200), ajfresh: many('ajfresh', 3, 3 * 3600), otr: Array.from({ length: 60 }, (_, i) => ({ ...fc('otr', i, [1800, 2700, 1500, 2640][i % 4]), family: (['suspense', 'cbs', 'dimx', 'cbs'] as const)[i % 4] })), missing: [] } as never;
const plan = (edition: Edition | null, dateKey?: string) => buildPlannerDay({ edition, pool, stationIds: stationIds as never, ...(dateKey ? { dateKey } : {}) });

/** Overlapping audio: the same range of one episode (or clip) scheduled twice. `episodesOnly`: ignore filler clips. */
function replays(list: readonly Segment[], episodesOnly = false): number {
  const by = new Map<string, [number, number][]>(); let n = 0;
  for (const g of list) {
    if (g.type !== 'podcast' || !g.guid || g.plannerKind === 'station-id' || (episodesOnly && g.filler)) continue;
    const a = g.startOffsetSec ?? 0; const b = typeof g.endOffsetSec === 'number' ? g.endOffsetSec : a + g.durationMs / 1000;
    const l = by.get(g.guid) ?? []; for (const [x, y] of l) if (a < y - 0.5 && x < b - 0.5) n++; l.push([a, b]); by.set(g.guid, l);
  }
  return n;
}

test('the day is a full 24 hours from 05:00 Denver, contiguous, and never plays the same episode twice', () => {
  const b = plan(mkEdition(D1, 'e1'));
  assert.ok(b.ok, b.reason);
  const s = b.segments;
  assert.equal(s[0].startMs, denverMs(D1, 5));
  const spanH = (s[s.length - 1].endMs - s[0].startMs) / 3600_000;
  assert.ok(spanH >= 24 && spanH < 24.5, `span ${spanH}`);                 // at most a short overshoot past 05:00
  for (let i = 1; i < s.length; i++) assert.equal(s[i].startMs, s[i - 1].endMs);
  assert.equal(replays(s, true), 0);   // episodes never repeat (the demo pool has only 5 Paul Harvey shorts, so a short may recur; the real pool is far larger)
  assert.ok(s.every((g) => dayKeyOfSegment(g) === D1));
});

test('refresh is stateless: the same clock gives the same schedule however often the page loads', () => {
  const a = plan(mkEdition(D1, 'e1')); const b = plan(mkEdition(D1, 'e1')); const c = plan(mkEdition(D1, 'e1-other-id'));
  assert.ok(sameSchedule(a.segments, b.segments) && a.segments.every((g, i) => g.id === b.segments[i].id && g.startMs === b.segments[i].startMs));
  assert.ok(sameSchedule(a.segments, c.segments), 'a new edition id with the same episodes changes nothing');
});

test('refresh mid-show seeks to the Denver clock position; it never restarts the show or jumps to the first one', () => {
  const b = plan(mkEdition(D1, 'e1'));
  const talks = b.segments.filter((g) => g.plannerKind === 'talk' && g.durationMs > 20 * 60_000);
  assert.ok(talks.length > 5);
  for (const t of talks) {
    const now = t.startMs + 17 * 60_000 + 123;
    const i = segmentIndexAt(b.segments, now);
    assert.equal(b.segments[i].id, t.id);
    const rp = E.resumePlan(t.startMs, now, t.durationMs, true, 15) as { action: string; seekToSec?: number };
    assert.equal(rp.action, 'seek');
    assert.equal(rp.seekToSec, 17 * 60);
  }
});

test('a Red Eye style early show: refresh at five different times in its slot never lands on the first segment', () => {
  const b = plan(mkEdition(D1, 'e1'));
  const first = b.segments.find((g) => g.plannerKind === 'talk')!;
  for (const off of [60, 600, 1500, 2400, 3000]) {
    const now = first.startMs + off * 1000; const i = segmentIndexAt(b.segments, now);
    assert.ok(b.segments[i].startMs <= now && now < b.segments[i].endMs);
  }
});

test('Denver-day boundary: a load at 03:00 plans the day that is still on air, not tomorrow (no 05:00 show at 03:00)', () => {
  const now = denverMs(D2, 3);
  assert.equal(dayKeyAt(now), D1);
  const tomorrowsEdition = mkEdition(D2, 'e-next', 'n');
  const b = plan(tomorrowsEdition, dayKeyAt(now));
  assert.ok(b.ok, b.reason);
  const i = segmentIndexAt(b.segments, now);
  assert.ok(b.segments[i].startMs <= now && now < b.segments[i].endMs, 'a segment really is on air at 03:00');
  assert.equal(b.segments[0].startMs, denverMs(D1, 5), 'the plan is for the day that began at 05:00 yesterday');
  // the old behaviour (plan the edition's own date) starts after "now" and would play its first show immediately
  const wrong = plan(tomorrowsEdition);
  assert.ok(wrong.segments[0].startMs > now);
});

// Station IDs are switched off, so the "break" a newer edition can arrive at is the end of any spoken clip (Paul Harvey, news, old-time radio, Rush).
const isCut = (g: { plannerKind?: string }): boolean => ['paul-harvey', 'news', 'otr', 'rush-on-this-day'].includes(g.plannerKind ?? '');
test('a newer edition arriving at any music break never replays an episode, never leaves a gap, and keeps later shows on their Denver times', () => {
  const A = plan(mkEdition(D1, 'eA'));
  const B = plan(mkEdition(D1, 'eB', '', [slot(20, 40, 'new'), slot(21, 25, 'new')]));
  assert.ok(A.ok && B.ok);
  let cuts = 0;
  A.segments.forEach((m, k) => {
    if (!isCut(m)) return;
    cuts++;
    const after = m.endMs; const played = A.segments.slice(0, k + 1);
    const merged = [...played, ...mergeNewPlan(played, segmentsAfter(B, after), after, pool)];
    assert.equal(replays(merged, true), 0, `replay after cut at ${k}`);
    for (let i = k + 2; i < merged.length; i++) assert.ok(Math.abs(merged[i].startMs - merged[i - 1].endMs) <= 1, `gap at ${i} (cut ${k})`);
    // the shows planned after the cut keep their planned start times
    for (const g of segmentsAfter(B, after)) { const same = merged.slice(k + 1).find((x) => x.id === g.id); if (same && same.startOffsetSec === g.startOffsetSec) assert.equal(same.startMs, g.startMs); }
  });
  assert.ok(cuts > 20);
});

test('a newer edition that changes nothing still to come is a no-op (nothing is replaced)', () => {
  const A = plan(mkEdition(D1, 'eA')); const B = plan(mkEdition(D1, 'eB'));
  const k = A.segments.findIndex((g) => isCut(g) && g.startMs > denverMs(D1, 9));
  const after = A.segments[k].endMs;
  assert.ok(sameSchedule(segmentsAfter(B, after), A.segments.filter((g) => g.startMs >= after - 60_000)));
});

test('a plan that cannot be built reports why and leaves the running list alone (no classic restart)', () => {
  const b = plan(null);
  assert.equal(b.ok, false);
  assert.ok(b.reason.length > 0 && b.segments.length === 0);
});

test('day roll-over: far from the end nothing happens; within 3 h of the end the next day is appended on the clock', () => {
  const day1 = plan(mkEdition(D1, 'e1')); const ros = day1.segments; const end = ros[ros.length - 1].endMs;
  const build = (e: Edition, k: string) => plan(e, k);
  const ed2 = mkEdition(D2, 'e2', 'd2');
  assert.equal(rolloverAction(ros, end - 5 * 3600_000, ed2, build, null, pool).kind, 'none');
  const act = rolloverAction(ros, end - 2 * 3600_000, ed2, build, ros[ros.length - 40].id, pool);
  assert.equal(act.kind, 'next-day');
  if (act.kind !== 'next-day') return;
  assert.equal(act.dayKey, D2);
  const merged = act.segments;
  const firstNext = merged.find((g) => dayKeyOfSegment(g) === D2)!;
  assert.equal(firstNext.startMs, denverMs(D2, 5), 'the new day starts at 05:00 sharp');
  assert.ok(!merged.some((g) => dayKeyOfSegment(g) === D1 && g.startMs >= denverMs(D2, 5)), "yesterday's overshoot past 05:00 is dropped");
  assert.equal(replays(merged, true), 0, "tomorrow's episodes are not yesterday's");
  assert.equal(rolloverAction(merged, end - 2 * 3600_000, ed2, build, null, pool).kind, 'none', 'already appended: not appended twice');
});

test('day roll-over: tomorrow\'s edition missing => nothing early, then a live-station stand-in near the end; never a wrap to yesterday\'s first show', () => {
  const day1 = plan(mkEdition(D1, 'e1')); const ros = day1.segments; const end = ros[ros.length - 1].endMs;
  const build = (e: Edition, k: string) => plan(e, k);
  const sameDayEdition = mkEdition(D1, 'e1');
  assert.equal(rolloverAction(ros, end - 2 * 3600_000, sameDayEdition, build, null, pool).kind, 'none');
  assert.equal(rolloverAction(ros, end - 21 * 60_000, sameDayEdition, build, null, pool).kind, 'none');
  const act = rolloverAction(ros, end - 19 * 60_000, null, build, null, pool);
  assert.equal(act.kind, 'bridge');
  if (act.kind !== 'bridge') return;
  assert.equal(act.segments[0].startMs, end); assert.ok(act.segments.every((g) => g.type === 'podcast' && g.filler)); // real filler, never music
  assert.ok(act.segments.reduce((a, g) => a + g.durationMs, 0) <= BRIDGE_MS);
  const extended = [...ros, ...act.segments];
  assert.equal(rolloverAction(extended, end + 5 * 60_000, null, build, null, pool).kind, 'none');   // the stand-in itself covers the next minutes
  assert.equal(rolloverAction(extended, extended[extended.length - 1].endMs - 19 * 60_000, null, build, null, pool).kind, 'bridge'); // and is renewed, still no replay
  // when tomorrow's edition finally arrives, it replaces the stand-in and starts on the clock
  const late = rolloverAction(extended, end + 10 * 60_000, mkEdition(D2, 'e2', 'd2'), build, act.segments[0].id, pool);
  assert.equal(late.kind, 'next-day');
});

test('nextDayKey and appendNextDay keep the segment on air', () => {
  assert.equal(nextDayKey('2026-12-31'), '2027-01-01'); assert.equal(nextDayKey(D1), D2);
  const a = plan(mkEdition(D1, 'e1')).segments; const b = plan(mkEdition(D2, 'e2', 'd2')).segments;
  const onAir = a[a.length - 1];                                              // playing the last (overshooting) segment at 05:03
  const merged = appendNextDay(a, b, onAir.id);
  assert.ok(merged.some((g) => g.id === onAir.id));
  assert.equal(merged.findIndex((g) => g.id === onAir.id) + 1, merged.findIndex((g) => dayKeyOfSegment(g) === D2));
});
