import assert from 'node:assert/strict';
import { MusicPicker, makeRng, TIERS, ARTIST_WINDOW, denverHour, type BreakTier } from './musicPicker';
import { planBreakPoints, buildPodcastSegments } from './breakPlanner';
import { buildAlexJonesSegments } from './alexJonesClock';
import { musicTracks, musicGenreIds, type MusicTrack } from './musicLibrary';

const genres = new Set(musicGenreIds);
const MIN = 60;
// Denver 10:00 on 2027-01-12 (UTC-7 in January): daytime, so no explicit songs
const DAY = Date.UTC(2027, 0, 12, 17, 0, 0);
// Denver 01:00 on 2027-01-13: overnight
const NIGHT = Date.UTC(2027, 0, 13, 8, 0, 0);
assert.equal(denverHour(DAY), 10); assert.equal(denverHour(NIGHT), 1);
const picker = (seed = 1, tracks: readonly MusicTrack[] = musicTracks) => new MusicPicker(tracks, genres, makeRng(seed));

// 1. Break points by episode length (the four gate cases plus boundaries)
assert.deepEqual(planBreakPoints(12 * MIN), []);
assert.deepEqual(planBreakPoints(35 * MIN).map((p) => p.atSec), [1050]);
assert.deepEqual(planBreakPoints(60 * MIN).map((p) => p.atSec), [1200, 2400]);
const p180 = planBreakPoints(180 * MIN);
assert.deepEqual(p180.map((p) => p.atSec), [2700, 5400, 8100]);
assert.ok(p180.every((p) => p.tier === 'chapter'));
assert.equal(planBreakPoints(19 * MIN + 59).length, 0);
assert.equal(planBreakPoints(20 * MIN).length, 1);
assert.equal(planBreakPoints(45 * MIN).length, 2);
assert.equal(planBreakPoints(75 * MIN).length, 2);
assert.equal(planBreakPoints(76 * MIN).length, 3);
assert.deepEqual(planBreakPoints(100 * MIN).map((p) => p.atSec), [1500, 3000, 4500]);
assert.equal(planBreakPoints(120 * MIN).length, 3);
assert.equal(planBreakPoints(121 * MIN).length, 2); // 3 chapters of about 40 min
assert.throws(() => planBreakPoints(0)); assert.throws(() => planBreakPoints(NaN));

// 2. Plans: talk parts cover the whole episode exactly once, in order; every episode ends with a bumper
for (const [min, mid] of [[12, 0], [35, 1], [60, 2], [100, 3], [180, 3]] as const) {
  const plan = buildPodcastSegments({ id: `e${min}`, title: 'x', durationSec: min * MIN }, picker(7), DAY);
  assert.equal(plan.midBreaks, mid, `${min} min`);
  const talk = plan.segments.filter((s) => s.kind === 'talk') as { fromSec: number; toSec: number }[];
  assert.equal(talk[0].fromSec, 0); assert.equal(talk[talk.length - 1].toSec, min * MIN);
  for (let i = 1; i < talk.length; i++) assert.equal(talk[i].fromSec, talk[i - 1].toSec);
  const last = plan.segments[plan.segments.length - 1];
  assert.ok(last.kind === 'break' && last.tier === 'bumper');
  const breakSec = plan.segments.reduce((a, s) => a + (s.kind === 'break' ? s.pick.totalSec : 0), 0);
  assert.equal(plan.totalSec, min * MIN + breakSec);
  assert.equal(plan.endMs, DAY + plan.totalSec * 1000);
}
const chapterPlan = buildPodcastSegments({ id: 'long', title: 'x', durationSec: 180 * MIN }, picker(3), DAY);
assert.ok(chapterPlan.segments.filter((s) => s.kind === 'break' && s.tier === 'chapter').every((s) => s.kind === 'break' && s.pick.stationId));

// 3. Song packing lands in the tier window for nearly every break (relaxing is allowed but must be rare and reported)
{
  const p = picker(11);
  let now = DAY, inWindow = 0, total = 0;
  const tiers: BreakTier[] = ['bumper', 'mid', 'chapter'];
  for (let i = 0; i < 90; i++) {
    const tier = tiers[i % 3];
    const pick = p.pick(tier, now);
    const sum = pick.tracks.reduce((a, t) => a + (t.durationSec as number), 0);
    assert.ok(pick.tracks.length >= 1 && pick.tracks.length <= TIERS[tier].maxTracks, `${tier} track count`);
    assert.equal(pick.fallback, null);
    if (sum >= TIERS[tier].loSec && sum <= TIERS[tier].hiSec) inWindow++;
    total++;
    now += (pick.totalSec + 25 * MIN) * 1000; // 25 minutes of talk between breaks
  }
  assert.ok(inWindow / total >= 0.9, `in-window ${inWindow}/${total}`);
}

// 4. Guards over a long simulated day: cooldown, artist-8, genre-2, no daytime explicit
{
  const tracks = musicTracks.map((t, i) => (i % 9 === 0 ? { ...t, explicit: true } : t)); // some explicit songs
  const p = picker(21, tracks);
  let now = DAY; const seq: { t: MusicTrack; at: number }[] = []; let relaxedCount = 0, breaks = 0;
  for (let i = 0; i < 120; i++) {
    const tier: BreakTier = i % 2 ? 'mid' : 'bumper';
    const pick = p.pick(tier, now);
    breaks++; if (pick.relaxed.length) relaxedCount++;
    let at = now;
    for (const t of pick.tracks) { seq.push({ t, at }); at += (t.durationSec as number) * 1000; }
    now = at + 12 * MIN * 1000;
  }
  // every explicit song that played, played between 22:00 and 05:00 Denver
  for (const { t, at } of seq) if (t.explicit === true) { const h = denverHour(at); assert.ok(h >= 22 || h < 5, `explicit at hour ${h}`); }
  // no daytime explicit when the break started in daytime
  // artist-8 and genre-2 held except in breaks that reported relaxing
  let artistViol = 0, genreViol = 0;
  for (let i = 0; i < seq.length; i++) {
    for (let j = Math.max(0, i - (ARTIST_WINDOW - 1)); j < i; j++) if (seq[j].t.artist === seq[i].t.artist) artistViol++;
    if (i >= 2 && seq[i].t.genre === seq[i - 1].t.genre && seq[i].t.genre === seq[i - 2].t.genre) genreViol++;
  }
  assert.ok(relaxedCount <= breaks * 0.15, `relaxed ${relaxedCount}/${breaks}`);
  assert.ok(artistViol <= relaxedCount * 2 && genreViol <= relaxedCount * 2, `violations artist ${artistViol} genre ${genreViol} relaxed ${relaxedCount}`);
  // within the 3-hour cooldown no song repeats unless a break reported relaxing 'cooldown'
  const lastAt = new Map<string, number>(); let coolViol = 0;
  for (const { t, at } of seq) { const prev = lastAt.get(t.id); if (prev !== undefined && at - prev < 3 * 3600_000) coolViol++; lastAt.set(t.id, at); }
  assert.ok(coolViol <= relaxedCount * 3, `cooldown violations ${coolViol}`);
}

// 5. Explicit songs never in daytime; allowed overnight
{
  const onlyExplicit = musicTracks.map((t) => ({ ...t, explicit: true }));
  const day = picker(2, onlyExplicit).pick('bumper', DAY);
  assert.equal(day.fallback, 'paul-harvey'); assert.equal(day.tracks.length, 0);
  const night = picker(2, onlyExplicit).pick('bumper', NIGHT);
  assert.equal(night.fallback, null); assert.ok(night.tracks.length === 1);
}

// 6. Overnight-only (no duration) songs never in daytime breaks
{
  const quarantined = musicTracks.map((t) => ({ ...t, durationSec: null, durationSource: 'unknown' as const }));
  assert.equal(picker(4, quarantined).pick('bumper', DAY).fallback, 'paul-harvey');
}

// 7. Empty library: Paul Harvey stands in, never an empty gap
{
  const pick = picker(5, []).pick('mid', DAY);
  assert.equal(pick.fallback, 'paul-harvey'); assert.ok(pick.totalSec >= 240);
}

// 8. Same seed, same plan; different seed, different plan
{
  const ep = { id: 'e', title: 'x', durationSec: 90 * MIN };
  const ids = (seed: number) => buildPodcastSegments(ep, picker(seed), DAY).segments.flatMap((s) => (s.kind === 'break' ? s.pick.tracks.map((t) => t.id) : []));
  assert.deepEqual(ids(9), ids(9)); assert.notDeepEqual(ids(9), ids(10));
}

// 9. Scarcity: tiny pool keeps playing (history is trimmed instead of stalling)
{
  const small = musicTracks.slice(0, 8);
  const p = picker(6, small); let now = DAY;
  for (let i = 0; i < 30; i++) { const pick = p.pick('bumper', now); assert.equal(pick.fallback, null); now += (pick.totalSec + 600) * 1000; }
}

// 10. Alex Jones clock: breaks stay on the wall clock (:29 and :57:50), talk covers the episode exactly
{
  const start = Date.UTC(2027, 0, 12, 17, 0, 0); // Denver 10:00:00
  const ep = { id: 'aj', title: 'x', durationSec: 3 * 3600 };
  const plan = buildAlexJonesSegments(ep, picker(8), start);
  const talk = plan.segments.filter((s) => s.kind === 'talk') as { fromSec: number; toSec: number }[];
  assert.equal(talk[0].fromSec, 0); assert.equal(talk[talk.length - 1].toSec, ep.durationSec);
  for (let i = 1; i < talk.length; i++) assert.equal(talk[i].fromSec, talk[i - 1].toSec);
  assert.equal(talk[0].toSec, 29 * MIN); // first break at :29
  let t = start; const breakStarts: number[] = [];
  for (const s of plan.segments) {
    if (s.kind === 'talk') t += (s.toSec - s.fromSec) * 1000;
    else { if (s.tier !== 'bumper') breakStarts.push(((t / 1000) % 3600)); t += s.pick.totalSec * 1000; }
  }
  assert.ok(breakStarts.length >= 5, `breaks ${breakStarts.length}`);
  for (const sec of breakStarts) assert.ok(Math.abs(sec - 29 * MIN) < 1 || Math.abs(sec - (57 * MIN + 50)) < 1, `break at ${sec}s of the hour`);
  assert.ok(plan.segments.some((s) => s.kind === 'break' && s.tier === 'clock-short' && s.pick.stationId));
}

console.log('breakPlanner.test.ts: all checks passed');
