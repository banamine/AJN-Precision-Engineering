// AJN On Air Phase 3: text dry run of one 24-hour day. Read-only: prints a timeline, writes nothing.
// Run from the repo root:   npx tsx tools/onair-dry-run.ts [--date 2026-12-01] [--durations podcast-durations-2026-11-29.json] [--seed 7] [--no-pop] [--archive-down]
//   --no-pop        Billboard songs only (no Pop & Hits from the app library)
//   --archive-down  pretend no archive music loads at all: every music break becomes a Live 109 backup stretch
// Real: the music library, the daily-loop show list (podcastSources.json), the planner rules.
// DEMO (clearly labelled in the output): episode lengths unless --durations is given, the evening shows, the specialty shows,
// the five Rush clips, and the Paul Harvey / news clips. Replace those with real data in Phase 5.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { planDay, formatDayPlan, summarizeDay, type TalkShow, type Clip } from '../src/onair/dayPlanner';
import { musicTracks, musicGenreIds } from '../src/onair/musicLibrary';
import { dailyLoopSources } from '../src/onair/dailyLoop';
import { denverParts } from '../src/onair/denverClock';
import { SPECIALTY_NAMES } from '../src/onair/weekdayRotation';
import { musicTracksFromPool, popPoolFromManifest, type ManifestAlbum } from '../src/onair/popLibrary';

const arg = (name: string): string | undefined => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const dateKey = arg('date') ?? denverParts(Date.now()).dateKey;
const seed = arg('seed') ? Number(arg('seed')) : undefined;
type Src = { id: string; name: string; enabled?: boolean; dailyMode?: string; dailyPriority?: number };
const raw = JSON.parse(readFileSync(join(process.cwd(), 'src/data/podcastSources.json'), 'utf8')) as Src[] | { sources: Src[] };
const sources: Src[] = Array.isArray(raw) ? raw : raw.sources;
const loop = dailyLoopSources(sources);

const real = new Map<string, number>();
const durFile = arg('durations');
if (durFile) {
  const d = JSON.parse(readFileSync(durFile, 'utf8')) as { rows: { name: string; durationSec: number | null }[] };
  for (const r of d.rows) if (r.durationSec) real.set(r.name, r.durationSec);
}
const demoMin = [62, 48, 95, 35, 70, 120, 55, 40, 85, 66, 30, 75, 90, 52, 45, 60, 38, 110, 50, 65];
const demoNotes: string[] = [];
const kindOf = (name: string): 'standard' | 'alex-jones' => (/alex jones|infowars/i.test(name) ? 'alex-jones' : 'standard');
const show = (id: string, name: string, sec: number): TalkShow => ({ id, name, kind: kindOf(name), episode: { id: `${id}-ep`, title: 'newest episode', durationSec: sec } });

const morningLoop = loop.map((s, i) => {
  const sec = real.get(s.name);
  if (!sec) demoNotes.push(`DEMO length for "${s.name}"`);
  return show(s.id ?? s.name, s.name, sec ?? demoMin[i % demoMin.length] * 60);
});
demoNotes.push('DEMO evening shows (two placeholders), DEMO specialty shows, DEMO Rush / Paul Harvey / news clips');
const specialty: Record<string, TalkShow[]> = {
  'coast-to-coast': [show('coast', 'Coast to Coast (demo)', 96 * 60)],
  'alex-jones-archive': [show('ajarch', 'Alex Jones archive (demo)', 190 * 60)],
  'long-john-nebel': [show('nebel', 'Long John Nebel (demo)', 200 * 60)],
  'nwo-1969': [show('nwo', 'NWO 1969 (demo)', 250 * 60)],
  'the-quash': [show('quash1', 'The Quash (demo)', 12 * 60), show('quash2', 'The Quash (demo)', 9 * 60)],
};
const clips = (p: string, n: number, sec: number): Clip[] => Array.from({ length: n }, (_, i) => ({ id: `${p}${i + 1}`, name: `${p} ${i + 1} (demo)`, durationSec: sec }));

const flag = (name: string): boolean => process.argv.includes(`--${name}`);
const manifest = JSON.parse(readFileSync(join(process.cwd(), 'src/data/musicAlbumsManifest.json'), 'utf8')) as { albums: ManifestAlbum[] };
const dedupe = JSON.parse(readFileSync(join(process.cwd(), 'src/data/musicDedupe.json'), 'utf8')) as { skip: Record<string, string[]> };
const pop = musicTracksFromPool(popPoolFromManifest(manifest.albums, dedupe.skip));
const tracks = flag('archive-down') ? [] : flag('no-pop') ? [...musicTracks] : [...musicTracks, ...pop.tracks];
console.log(`Music: ${musicTracks.length} Billboard songs, ${pop.tracks.length} Pop & Hits songs from the app library (${pop.skippedNoLength} left out: length only estimated)${flag('archive-down') ? ' | ARCHIVE-DOWN TEST: no songs, Live 109 backup' : flag('no-pop') ? ' | --no-pop: Billboard only' : ''}`);
const plan = planDay({
  dateKey, seed, morningLoop,
  eveningShows: [show('aj-live', 'Alex Jones live (demo)', 180 * 60), show('war-room', 'War Room (demo)', 60 * 60)],
  specialty, rushSlots: clips('Rush On This Day', 5, 37 * 60), paulHarvey: clips('Paul Harvey', 5, 240), news: clips('News clip', 5, 300),
  music: { tracks, genres: new Set(musicGenreIds) },
  backup: { stations: ['Classic Rock 109', 'Classic Hits 109'] },
});

console.log(`AJN On Air 24-hour dry run for ${dateKey} (Denver). Weekday specialty: ${SPECIALTY_NAMES[plan.specialty]}.`);
console.log(`Daily loop from podcastSources.json: ${loop.length} shows. ${real.size ? `Real lengths for ${real.size}.` : 'No --durations file: all episode lengths are DEMO.'}`);
for (const n of demoNotes) console.log(`  ${n}`);
console.log(formatDayPlan(plan));
console.log('\n=== SOFT-SLIDE (minutes from the pinned time; window is -5 / +15) ===');
for (const s of plan.slides) console.log(`${s.label}: ${(s.slideSec / 60).toFixed(1)}`);
console.log('\n=== WARNINGS ===');
console.log(plan.warnings.length ? plan.warnings.join('\n') : 'none');
console.log('\n=== NOT PLAYED TODAY ===');
console.log(plan.unplayed.length ? plan.unplayed.map((u) => `${u.phase}: ${u.showId} (${Math.round(u.remainingSec / 60)} min left)`).join('\n') : 'none');
console.log('\n=== SUMMARY ===');
console.log(JSON.stringify(summarizeDay(plan), null, 2));
