// Concerts on On Air: whole, evening and overnight only, never cut. Run: npx tsx --test src/onair/concerts.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { buildPlannerDay, concertPlannedMs, CONCERT_EXIT_PAD_SEC } from './plannerAdapter';
import { concertClips, CONCERT_MAX_SEC, CONCERT_MIN_SEC, CONCERT_PER_DAY_WINDOW, type ConcertFill } from '../../server/onairFiller';
import { mixedLengthsMs } from './trackMix';
import { DEFAULT_PARAMS } from './runOfShow';
import { AJN_PLAYOUT as E } from './engine.js';
import { deadAirStep, newDeadAirState } from './deadAir';
import { denverMs, denverParts } from './denverClock';
import stationIds from '../data/stationIds.json';

const DATE = '2026-12-14';
const slot = (n: number, min: number) => ({ showId: `show${n}`, showName: `Show ${n} (podcast)`, channelId: `ch${n}`, programId: `prog${n}`, guid: `g${n}`, title: `Episode ${n}`, src: `https://example.test/${n}.mp3`, durationSeconds: min * 60, publishedMs: denverMs(DATE, 3), label: 'today' });
const edition = { editionId: 'e1', dateKey: DATE, startMs: denverMs(DATE, 5), endMs: denverMs(DATE, 29), lengthMs: 0, loopEndMs: 0, loop: [40, 52, 35, 61, 44, 38, 70, 30, 55, 48].map((m, i) => slot(i + 1, m)), tail: [] } as never;
const fc = (kind: string, i: number, dur: number, channel: string) => ({ kind, channelId: `c-${kind}`, channel, showId: `${kind}${i}`, title: `${kind} ${i}`, src: `https://example.test/${kind}${i}.mp3`, startSec: 0, durSec: dur, clipDate: null });
const many = (kind: string, n: number, dur: number, ch?: string) => Array.from({ length: n }, (_, i) => fc(kind, i, dur + (i % 5) * 7, ch ?? kind));

/** A fake concert: `tracks` songs of varied length; the last one is `lastSec` long. */
const concert = (i: number, tracks: number, lastSec = 240): ConcertFill => {
  const durs = Array.from({ length: tracks }, (_, k) => (k === tracks - 1 ? lastSec : 180 + ((i * 37 + k * 53) % 240)));
  return { id: `conc${i}`, title: `Concert ${i}`, date: '1996-05-04', artUrl: null, src: `concert:conc${i}`, durSec: durs.reduce((a, b) => a + b, 0), tracks: durs.map((d, k) => ({ src: `/download/conc${i}/t${k + 1}.mp3`, title: `Song ${k + 1}`, durMs: d * 1000 })) };
};
const concerts = Array.from({ length: 30 }, (_, i) => concert(i, 9 + (i % 9), i % 7 === 0 ? 12 : 240)); // includes concerts whose last track is only 12 s
const pool = {
  schemaVersion: 1, builtAt: 'x', news: many('news', 40, 280), long: many('long', 3, 3 * 3600, 'INFO WARS SURVIVAL'), quash: many('quash', 3, 2400), talk: many('talk', 3, 5400, 'Coast to Coast AM'),
  harvey: many('harvey', 80, 225), rush: many('rush', 6, 3400), ajfresh: many('ajfresh', 2, 10200, 'The Alex Jones Show'), concerts,
  otr: Array.from({ length: 80 }, (_, i) => ({ ...fc('otr', i, [1800, 2750, 1500, 2640][i % 4], ['SUSPENSE', 'CBS Radio Mystery Theater', 'Dimension X', 'CBS Radio Mystery Theater'][i % 4]), family: (['suspense', 'cbs', 'dimx', 'cbs'] as const)[i % 4] })), missing: [],
} as never;
const DAYS = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
const build = (dateKey: string, p = pool) => buildPlannerDay({ edition: { ...(edition as object), dateKey } as never, pool: p, stationIds: stationIds as never, dateKey });
const concertSegs = (b: ReturnType<typeof build>) => b.segments.filter((g) => g.plannerKind === 'concert');

test('concerts do appear (the checks below are not empty) and every one is in the evening or overnight, never in the daytime', () => {
  let total = 0;
  for (const d of DAYS) {
    const b = build(d); assert.ok(b.ok, b.reason);
    for (const g of concertSegs(b)) {
      total++;
      const h = denverParts(g.startMs).hour;
      assert.ok(h >= 18 || h < 5, `${d}: concert "${g.name}" starts at ${h}:xx Denver (daytime)`);
    }
    // nothing at all from the concert pool between 05:00 and 18:00 Denver
    const dayStart = denverMs(d, 5), eveStart = denverMs(d, 18);
    for (const g of b.segments) if (g.startMs >= dayStart && g.startMs < eveStart) assert.notEqual(g.plannerKind, 'concert');
  }
  assert.ok(total >= 5, `only ${total} concerts over ${DAYS.length} days`);
});

test('every concert plays whole: all its tracks, in order, and the real engine leaves the block only after the last track', () => {
  let n = 0;
  for (const d of DAYS) for (const g of concertSegs(build(d))) {
    n++;
    const src = concerts.find((c) => c.title === g.name) as ConcertFill; assert.ok(src, g.name);
    assert.equal(g.type, 'music'); assert.equal(g.plannedSource, 'Library');
    assert.deepEqual((g.plannedTracks ?? []).map((t) => t.src), src.tracks.map((t) => t.src), 'every track, in order');
    const mixed = mixedLengthsMs(src.tracks.map((t) => t.durMs));
    const total = mixed.reduce((a, b) => a + b, 0);
    assert.equal(g.durationMs, total); assert.equal(g.durationMs, concertPlannedMs(src));
    assert.equal(g.musicSec, Math.round(total / 1000) + CONCERT_EXIT_PAD_SEC);
    // the engine's own block-exit rule, with the numbers the player really passes it
    const ex = E.musicExitAtMs(g.startMs, E.paramsForSegment(g, DEFAULT_PARAMS), [], false, 'Library', mixed);
    assert.equal(ex.exitAtMs - g.startMs, total, `${g.name}: the engine would leave after ${(ex.exitAtMs - g.startMs) / 1000}s, the whole concert is ${total / 1000}s`);
    assert.equal(ex.reason, 'library_track_boundary');
    if (src.tracks.length > 1) assert.ok(ex.exitAtMs - g.startMs > mixed[0], 'never leaves after track 1');
  }
  assert.ok(n >= 5);
});

test('a concert whose last track is very short is still played to its last second by the engine rule (the exit pad)', () => {
  const c = concert(1, 12, 12); const mixed = mixedLengthsMs(c.tracks.map((t) => t.durMs)); const total = mixed.reduce((a, b) => a + b, 0);
  const seg = { musicSec: Math.round(total / 1000) + CONCERT_EXIT_PAD_SEC };
  const ex = E.musicExitAtMs(0, E.paramsForSegment(seg, DEFAULT_PARAMS), [], false, 'Library', mixed);
  assert.equal(ex.exitAtMs, total);
});

test('dead-air skipping cannot end a concert: it only runs on podcast segments, and a concert is a music block', () => {
  const hook = readFileSync('src/onair/useOnAirPlayout.ts', 'utf8');
  const line = hook.split('\n').find((l) => l.includes('const onPodcast ='));
  assert.ok(line, 'dead-air gate not found in the playout hook');
  assert.match(line as string, /m\.activeSegment\?\.type === 'podcast'/);
  for (const d of DAYS) for (const g of concertSegs(build(d))) assert.notEqual(g.type, 'podcast');
  // and even fed pure silence on track 1, the detector itself never fires outside the last 3 minutes of a file
  const st = newDeadAirState('k'); let v = 'ok';
  for (let t = 0; t < 20; t++) v = deadAirStep(st, { levelDb: -80, nowMs: t * 1000, remainingSec: 900, standbyReady: true, tapLive: true });
  assert.equal(v, 'ok');
});

test('never two concerts back to back, none twice in a day, and the date rotation moves on', () => {
  const lists: string[][] = [];
  for (const d of DAYS) {
    const b = build(d); const cs = concertSegs(b);
    assert.equal(new Set(cs.map((g) => g.name)).size, cs.length, `${d}: a concert repeated in one day`);
    for (let i = 1; i < b.segments.length; i++) assert.ok(!(b.segments[i].plannerKind === 'concert' && b.segments[i - 1].plannerKind === 'concert'), `${d}: two concerts in a row`);
    lists.push(cs.map((g) => g.name));
  }
  assert.notDeepEqual(lists[0], lists[1]);
});

test('no concerts in the pool: the day builds exactly as before, with a plain note', () => {
  const none = { ...(pool as object), concerts: undefined } as never;
  const b = build(DATE, none); assert.ok(b.ok, b.reason);
  assert.equal(concertSegs(b).length, 0);
  assert.ok(b.notes.some((x) => /no concerts/.test(x)));
});

test('the schedule stays contiguous with concerts in it, and the pinned Rush slots still land in their window', () => {
  for (const d of DAYS) {
    const b = build(d); assert.ok(b.ok, b.reason);
    for (let i = 1; i < b.segments.length; i++) assert.equal(b.segments[i].startMs, b.segments[i - 1].endMs);
    for (const s of b.plan?.slides ?? []) if (/Rush/.test(s.label)) assert.ok(s.slideSec <= 15 * 60 && s.slideSec >= -5 * 60, `${d} ${s.label} slid ${s.slideSec}s`);
  }
});

const lib = (tracks: { f: string; t: string; d: number; n: number }[], id: string, dateOver = '') => ({ id, title: id, date: dateOver, art: 'cover.jpg', thumb: null, tracks });
const tr = (durs: number[]) => durs.map((d, i) => ({ f: `a b/${i + 1}.mp3`, t: `T${i + 1}`, d, n: i + 1 }));
test('server: only whole, fully-timed concerts of a playable length go into the pool, in order, with a day window', () => {
  const ok = lib(tr([600, 600, 600, 600, 600, 600]), 'ok1'), shortC = lib(tr([300, 300]), 'short'), longC = lib(tr(Array(20).fill(600)), 'long');
  const unknownLen = lib([...tr([900, 900]), { f: 'x.mp3', t: 'x', d: 0, n: 3 }], 'nolen'), tinyLast = lib(tr([900, 900, 5]), 'tinylast');
  const man = { pools: [{ concerts: [ok, shortC, longC, unknownLen, tinyLast, ok] }] };
  const r = concertClips(man, new Date('2026-12-14T12:00:00Z'));
  assert.deepEqual(r.clips.map((c) => c.id), ['ok1']);
  const c = r.clips[0];
  assert.equal(c.durSec, 3600); assert.equal(c.tracks.length, 6);
  assert.deepEqual(c.tracks.map((t) => t.title), ['T1', 'T2', 'T3', 'T4', 'T5', 'T6']);
  assert.equal(c.tracks[0].src, '/download/ok1/a%20b/1.mp3');
  assert.ok(c.durSec >= CONCERT_MIN_SEC && c.durSec <= CONCERT_MAX_SEC);
  const big = { pools: [{ concerts: Array.from({ length: 120 }, (_, i) => lib(tr([900, 900, 900, 900]), `c${i}`)) }] };
  const a = concertClips(big, new Date('2026-12-14T12:00:00Z')), b = concertClips(big, new Date('2026-12-15T12:00:00Z')), a2 = concertClips(big, new Date('2026-12-14T23:00:00Z'));
  assert.equal(a.clips.length, CONCERT_PER_DAY_WINDOW);
  assert.deepEqual(a.clips.map((x) => x.id), a2.clips.map((x) => x.id), 'same UTC day = same window');
  assert.equal(new Set([...a.clips, ...b.clips].map((x) => x.id)).size, 2 * CONCERT_PER_DAY_WINDOW, 'next day starts further along, no overlap');
  assert.equal(concertClips({ pools: [] }, new Date()).clips.length, 0);
});
