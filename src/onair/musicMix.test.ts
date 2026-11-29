import assert from 'node:assert/strict';
import manifest from '../data/musicAlbumsManifest.json';
import dedupe from '../data/musicDedupe.json';
import { musicTracks, musicGenreIds, type MusicTrack } from './musicLibrary';
import { musicTracksFromPool, popPoolFromManifest, splitArtistTitle, type ManifestAlbum } from './popLibrary';
import { MusicPicker, makeRng, POP_SOURCE } from './musicPicker';
import { planDay, summarizeDay, SLIDE_EARLY_SEC, SLIDE_LATE_SEC, type DayInputs, type TalkShow, type Clip } from './dayPlanner';
import { MusicFailover, FAILURES_TO_TRIP, RETRY_AFTER_SEC, STATION_COOLDOWN_SEC } from './musicFailover';
import { denverMs, denverParts } from './denverClock';

const genres = new Set(musicGenreIds);
const MIN = 60;

// 1. Pop adapter on the real manifest
const albums = (manifest as unknown as { albums: ManifestAlbum[] }).albums;
const skip = (dedupe as unknown as { skip: Record<string, string[]> }).skip;
const pool = popPoolFromManifest(albums, skip);
const pop = musicTracksFromPool(pool);
assert.ok(pop.tracks.length > 100, `expected 100+ Pop & Hits tracks, got ${pop.tracks.length}`);
assert.equal(new Set(pop.tracks.map((t) => t.id)).size, pop.tracks.length, 'unique ids');
assert.ok(pop.tracks.every((t) => t.source === POP_SOURCE && t.genre === 'pop-hits' && (t.durationSec as number) > 0 && t.durationSource === 'verified'));
assert.ok(pop.tracks.every((t) => t.file.startsWith('/download/')), 'play path kept');
assert.deepEqual(splitArtistTitle('Acraze - Do it to it (ft Cherish)', 'VA - Car Music 2022'), { artist: 'Acraze', title: 'Do it to it (ft Cherish)' });
assert.deepEqual(splitArtistTitle('Song Without Dash', 'Album X'), { artist: 'Album X', title: 'Song Without Dash' });
// a track with no real length is left out, not guessed
const noLen = musicTracksFromPool({ items: [{ id: 'a', tracks: [{ src: '/x.mp3', title: 'T', durationSeconds: undefined }, { src: '/y.mp3', title: 'U', durationSeconds: 200 }] }] });
assert.equal(noLen.tracks.length, 1); assert.equal(noLen.skippedNoLength, 1);
// dedupe sidecar respected
const first = albums.find((a) => a.g === 'Pop & Hits' && skip[a.i]?.length);
if (first) { const skipped = new Set(skip[first.i]); assert.ok(!pop.tracks.some((t) => skipped.has(decodeURIComponent(t.file.split('/').pop() as string)))); }

// 2. Picker ignores a song with no length (never plans NaN)
{
  const bad: MusicTrack = { ...musicTracks[0], id: 'bad', durationSec: null, durationSource: 'unknown' };
  const p = new MusicPicker([bad, ...musicTracks], genres, makeRng(3));
  const night = Date.UTC(2027, 0, 13, 8, 0, 0);
  for (let i = 0; i < 20; i++) { const b = p.pick('mid', night + i * 8 * MIN * 1000); assert.ok(Number.isFinite(b.totalSec) && !b.tracks.some((t) => t.id === 'bad')); }
}

// 3. Mixed library through whole days
const mk = (id: string, min: number, kind: 'standard' | 'alex-jones' = 'standard'): TalkShow => ({ id, name: id, kind, episode: { id: id + '-ep', title: 'ep', durationSec: min * 60 } });
const clips = (p: string, n: number, sec: number): Clip[] => Array.from({ length: n }, (_, i) => ({ id: `${p}${i + 1}`, name: `${p} ${i + 1}`, durationSec: sec }));
const inputs = (dateKey: string, tracks: readonly MusicTrack[], over: Partial<DayInputs> = {}): DayInputs => ({
  dateKey,
  morningLoop: [62, 48, 95, 35, 70, 120, 55, 40, 85, 66, 30, 75].map((m, i) => mk('show' + (i + 1), m)),
  eveningShows: [mk('aj-live', 180, 'alex-jones'), mk('warroom', 60)], specialty: {},
  rushSlots: clips('rush', 5, 37 * MIN), paulHarvey: clips('ph', 3, 240), news: clips('news', 3, 300),
  music: { tracks, genres }, ...over,
});
const both = [...musicTracks, ...pop.tracks];
for (const d of ['2026-12-01', '2026-12-02', '2026-12-05', '2026-10-31']) {
  const plan = planDay(inputs(d, both));
  const s = summarizeDay(plan);
  const share = s.popSongs / s.songsPlayed;
  assert.ok(share > 0.25 && share < 0.55, `${d}: pop share ${share.toFixed(2)} should sit near 40%`);
  const e = plan.entries;
  for (let i = 1; i < e.length; i++) assert.equal(e[i].startMs, e[i - 1].endMs, `${d}: gap at ${i}`);
  for (const r of plan.slides.filter((x) => x.label.startsWith('Rush'))) assert.ok(r.slideSec >= -SLIDE_EARLY_SEC && r.slideSec <= SLIDE_LATE_SEC, `${d}: ${r.label} slid ${r.slideSec}`);
  const night = e.filter((x) => x.phase === 'overnight' && x.kind === 'music').flatMap((x) => x.tracks ?? []);
  assert.ok(night.some((id) => id.startsWith('pop::')) && night.some((id) => id.startsWith('billboard')), `${d}: overnight mixes both sources`);
  // cooldown: no song inside 3 h without a flag (checked at break start against each song's end, as the picker does)
  const dur = new Map(both.map((t) => [t.id, t.durationSec as number]));
  const last = new Map<string, number>();
  for (const x of e.filter((y) => y.kind === 'music' && y.tracks)) {
    let off = x.startMs;
    for (const id of x.tracks as string[]) {
      const prev = last.get(id);
      if (prev !== undefined && x.startMs - prev < 3 * 3600_000) assert.ok((x.relaxed ?? []).includes('cooldown'), `${d}: ${id} repeated inside 3 h`);
      off += (dur.get(id) as number) * 1000; last.set(id, off);
    }
  }
  assert.equal(s.backupMin, 0);
}
// Only Billboard supplied: no pop at all, and a source roll never happens
assert.equal(summarizeDay(planDay(inputs('2026-12-01', musicTracks))).popSongs, 0);
// Weights are honoured
{
  const heavy = summarizeDay(planDay(inputs('2026-12-01', both, { music: { tracks: both, genres, sourceWeights: { [POP_SOURCE]: 0.8 } } })));
  const light = summarizeDay(planDay(inputs('2026-12-01', both, { music: { tracks: both, genres, sourceWeights: { [POP_SOURCE]: 0.1 } } })));
  assert.ok(heavy.popSongs / heavy.songsPlayed > light.popSongs / light.songsPlayed + 0.3);
}
// Deterministic
assert.equal(JSON.stringify(planDay(inputs('2026-12-03', both)).entries), JSON.stringify(planDay(inputs('2026-12-03', both)).entries));

// 4. Archive down at plan time: Live 109 backup fills every music break, never a gap, never a silent hole
{
  const withBackup = planDay(inputs('2026-12-01', [], { backup: { stations: ['Classic Rock 109', 'Classic Hits 109'] } }));
  const e = withBackup.entries;
  for (let i = 1; i < e.length; i++) assert.equal(e[i].startMs, e[i - 1].endMs);
  const bk = e.filter((x) => x.role === 'backup-live-109');
  assert.ok(bk.length > 30);
  assert.ok(bk.every((x) => x.station === 'Classic Rock 109' || x.station === 'Classic Hits 109'));
  assert.ok(new Set(bk.slice(0, 4).map((x) => x.station)).size === 2, 'stations alternate');
  assert.ok(withBackup.warnings.filter((w) => w.includes('Live 109 backup')).length >= 3, 'reported once per daypart');
  assert.ok(summarizeDay(withBackup).backupMin > 200);
  assert.ok(e.filter((x) => x.kind === 'music').every((x) => x.role === 'backup-live-109'));
  for (const r of withBackup.slides.filter((x) => x.label.startsWith('Rush'))) assert.ok(r.slideSec >= -SLIDE_EARLY_SEC && r.slideSec <= SLIDE_LATE_SEC);
  const noBackup = planDay(inputs('2026-12-01', []));
  assert.ok(noBackup.entries.some((x) => x.role === 'paul-harvey-fallback'), 'without a backup, Paul Harvey stands in');
  assert.ok(!noBackup.entries.some((x) => x.role === 'backup-live-109'));
}

// 5. Run-time failover
{
  const f = new MusicFailover(['Classic Rock 109', 'Classic Hits 109']);
  const t0 = denverMs('2026-12-01', 10);
  assert.deepEqual(f.breakStarts(t0), { source: 'archive', probe: false });
  assert.equal(f.status(t0).message, 'Library music');
  // one failure: skip the song
  assert.equal(f.trackFailed(t0, 400).action, 'skip-track');
  // a song that plays resets the count
  f.trackStarted();
  assert.equal(f.trackFailed(t0, 400).action, 'skip-track');
  // two in a row: backup for the rest of the break
  const a = f.trackFailed(t0 + 5000, 380);
  assert.equal(a.action, 'use-backup');
  if (a.action === 'use-backup') { assert.equal(a.station, 'Classic Rock 109'); assert.equal(a.forSec, 380); }
  assert.ok(f.status(t0 + 5000).message.includes('playing Classic Rock 109 as backup'));
  assert.equal(f.status(t0 + 5000).state, 'backup-live');
  // next breaks go straight to the backup, until the retry time
  const mid = f.breakStarts(t0 + 60_000);
  assert.deepEqual(mid, { source: 'backup', station: 'Classic Rock 109' });
  // station fails: the other one, and the first is left alone for the cooldown
  const s2 = f.stationFailed('Classic Rock 109', t0 + 70_000, 300);
  assert.equal(s2.action, 'use-backup'); if (s2.action === 'use-backup') assert.equal(s2.station, 'Classic Hits 109');
  const s3 = f.stationFailed('Classic Hits 109', t0 + 80_000, 250);
  assert.equal(s3.action, 'no-audio'); // both stations dead: explicit error, no pretend audio
  assert.equal(f.status(t0 + 80_000).state, 'no-audio');
  assert.equal(f.breakStarts(t0 + 90_000).source, 'none');
  // after the station cooldown a station is tried again
  assert.equal(f.breakStarts(t0 + 80_000 + STATION_COOLDOWN_SEC * 1000 + 1000).source, 'backup');
  // after the retry time the archive is probed; a song that plays clears the backup, a failure goes straight back to it
  const probeAt = t0 + 5000 + RETRY_AFTER_SEC * 1000;
  assert.deepEqual(f.breakStarts(probeAt), { source: 'archive', probe: true });
  assert.equal(f.trackFailed(probeAt, 400).action, 'use-backup'); // failures are still at the trip level
  const again = f.breakStarts(probeAt + 1000);
  assert.equal(again.source, 'backup'); // back on the backup (whichever station is alive)
  f.trackStarted();
  assert.deepEqual(f.breakStarts(probeAt + 2000), { source: 'archive', probe: false });
  assert.equal(FAILURES_TO_TRIP, 2);
  // never asks for a backup shorter than 30 s
  const g = new MusicFailover(['A']); g.trackFailed(0, 5); const ga = g.trackFailed(1, 5);
  assert.equal(ga.action, 'use-backup'); if (ga.action === 'use-backup') assert.equal(ga.forSec, 30);
  assert.equal(new MusicFailover([]).trackFailed(0, 100).action, 'skip-track');
  const none = new MusicFailover([]); none.trackFailed(0, 100); assert.equal(none.trackFailed(1, 100).action, 'no-audio');
}
void denverParts;
console.log('musicMix.test.ts: all checks passed');
