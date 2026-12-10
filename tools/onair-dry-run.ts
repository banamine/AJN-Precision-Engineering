// AJN On Air: text dry run of one 24-hour day, NO MUSIC. Read-only: prints a timeline, writes nothing.
// Run from the repo root:   npx tsx tools/onair-dry-run.ts [--date 2026-12-14] [--thin]
// REAL: the daily-loop show list (podcastSources.json), the planner rules, the old-time radio / Paul Harvey / Nebel / NWO episode lengths
//       (src/data/audioItemSnapshot.json, saved Nov 11), the rotation (rotation.ts), the Rush file length (3482 s, test-rush.ts).
// ASSUMED (printed in the output): today's fresh podcast lengths, the current Alex Jones shows, the Quash episode lengths, the news clip lengths.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { planDay, formatDayPlan, summarizeDay, type TalkShow, type Clip, type OtrClip, type OtrFamilyKey } from '../src/onair/dayPlanner';
import { dailyLoopSources } from '../src/onair/dailyLoop';
import { denverParts } from '../src/onair/denverClock';
import { rotatedPool } from '../src/onair/rotation';
import { PER_DAY } from '../src/onair/plannerAdapter';
import { SPECIALTY_NAMES } from '../src/onair/weekdayRotation';

const arg = (n: string): string | undefined => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const dateKey = arg('date') ?? denverParts(Date.now()).dateKey;
const thin = process.argv.includes('--thin');
const noAj = process.argv.includes('--no-aj');
const root = process.cwd();
const snap = JSON.parse(readFileSync(join(root, 'src/data/audioItemSnapshot.json'), 'utf8')).items as Record<string, { files: { file: string; durationSeconds: number }[] }>;
const files = (item: string) => (snap[item]?.files ?? []).filter((f) => f.durationSeconds > 0).map((f) => ({ src: `${item}/${f.file}`, name: f.file.replace(/\.mp3$/i, ''), dur: Math.round(f.durationSeconds) }));
const mkClips = (list: { src: string; name: string; dur: number }[]): (Clip & { src: string })[] => list.map((f) => ({ id: f.src, src: f.src, name: f.name, durationSec: f.dur }));

const FAM: [string, OtrFamilyKey, number, number][] = [
  ['SUSPENSE_Radio_Digitally_Restored_Collection', 'suspense', 900, 4800], ['cbsrmt-74-02-08-33-conspiracy-to-defraud', 'cbs', 900, 4800],
  ['OTRR_Dimension_X_Singles', 'dimx', 900, 4800], ['Science_Fiction_Radio_Atom_Age_Adventures', 'dimx', 900, 4800],
  ['LightsOutoldTimeRadio', 'backup', 900, 4800], ['OTRR_Crime_Classics_Singles', 'backup', 900, 4800], ['OTRR_Space_Patrol_Singles', 'backup', 900, 4800],
];
const otr: OtrClip[] = [];
for (const fam of ['suspense', 'cbs', 'dimx', 'backup'] as OtrFamilyKey[]) {
  const list = FAM.filter((f) => f[1] === fam).flatMap((f) => files(f[0]).filter((x) => x.dur >= f[2] && x.dur <= f[3]));
  for (const c of rotatedPool(list, `otr-${fam}`, dateKey, PER_DAY.otr)) otr.push({ id: `otr:${otr.length}`, name: c.name, durationSec: c.dur, family: fam });
}
const harvey = rotatedPool(mkClips(files('paul-harvey-trots-23').filter((x) => x.dur >= 60 && x.dur <= 900).map((x) => x)), 'harvey', dateKey, PER_DAY.harvey);
let seedN = 7; const rnd = () => { seedN = (seedN * 1103515245 + 12345) & 0x7fffffff; return seedN / 0x7fffffff; };
const newsRaw = Array.from({ length: 120 }, (_, i) => ({ src: `news/${i}`, name: `cable-news clip ${i + 1}`, dur: Math.round(240 + rnd() * 80) }));
const news = rotatedPool(mkClips(newsRaw), 'news', dateKey, PER_DAY.news);

const raw = JSON.parse(readFileSync(join(root, 'src/data/podcastSources.json'), 'utf8')) as { id: string; name: string; enabled?: boolean; dailyMode?: string; dailyPriority?: number }[] | { sources: any[] };
const loop = dailyLoopSources(Array.isArray(raw) ? raw : raw.sources);
const ASSUMED_MIN = [38, 45, 62, 35, 50, 55, 40, 30, 48, 42, 25, 52, 60, 36, 33, 45, 28, 40];
const morningLoop: TalkShow[] = loop.slice(0, thin ? 7 : loop.length).map((s, i) => ({ id: `pod:${s.id}`, name: s.name, kind: 'standard', episode: { id: `pod:${s.id}:ep`, title: 'fresh episode (assumed length)', durationSec: ASSUMED_MIN[i % ASSUMED_MIN.length] * 60 } }));
const aj: TalkShow[] = [1, 2, 3].map((n) => ({ id: `aj:${n}`, name: 'The Alex Jones Show', kind: 'alex-jones', episode: { id: `aj:${n}:ep`, title: `current show ${n} (assumed 2h50)`, durationSec: 10200 } }));
const show = (id: string, name: string, f: { name: string; dur: number }): TalkShow => ({ id, name, kind: 'standard', episode: { id: `${id}:ep`, title: f.name, durationSec: f.dur } });
const nebel = files('TheLongJohnNebelCollection').filter((x) => x.dur >= 3600).slice(0, 4).map((f, i) => show(`nebel:${i}`, 'Long John Nebel', f));
const nwo = files('new-world-order-exposed-by-insider-in-1969-deleated-from-web').map((f, i) => show(`nwo:${i}`, 'New World Order Exposed (1969)', f));
const coast = files('coast-2-coast-2013-01-11').map((f, i) => show(`c2c:${i}`, 'Coast to Coast AM', f));
const quash: TalkShow[] = [2700, 2400, 3100, 2200].map((d, i) => show(`quash:${i}`, 'The Quash', { name: `episode ${i + 1} (assumed length)`, dur: d }));
const ajArchive: TalkShow[] = [1, 2].map((n) => show(`ajarc:${n}`, 'Alex Jones archive', { name: `archive show ${n} (assumed 3h)`, dur: 10800 }));
const rush: (Clip | null)[] = [0, 1, 2, 3, 4].map((i) => ({ id: `rush:${i}`, name: `On This Day hour ${i + 1}`, durationSec: 3482 }));

const plan = planDay({ dateKey, morningLoop, eveningShows: noAj ? [] : aj, specialty: { 'coast-to-coast': coast, 'long-john-nebel': nebel, 'nwo-1969': nwo, 'the-quash': quash, 'alex-jones-archive': ajArchive }, rushSlots: rush, paulHarvey: harvey, news, otr, stationIdSec: 10 });
const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][plan.weekday];
console.log(`DRY RUN ${dateKey} (${day}), specialty: ${SPECIALTY_NAMES[plan.specialty]}${thin ? ', THIN DAY (7 fresh podcasts)' : ''}${noAj ? ', NO current Alex Jones show in the feed' : ''}`);
console.log(`ASSUMED: fresh podcast lengths ${ASSUMED_MIN.slice(0, morningLoop.length).join('/')} min; current Alex Jones shows 2h50; Quash episodes 36-52 min; news clips 240-320 s; archive Alex Jones 3 h.`);
console.log(`REAL: ${harvey.length} Paul Harvey clips, ${otr.filter((c) => c.family !== 'backup').length} main + ${otr.filter((c) => c.family === 'backup').length} backup old-time radio episodes (Nov 11 snapshot), Rush hour 3482 s.`);
console.log(formatDayPlan(plan));
console.log('\nSLIDES (pinned slots):'); for (const s of plan.slides) console.log(`  ${s.label.padEnd(30)} fired ${s.slideSec >= 0 ? '+' : ''}${(s.slideSec / 60).toFixed(1)} min`);
console.log('\nWARNINGS:'); for (const w of plan.warnings) console.log('  - ' + w); if (!plan.warnings.length) console.log('  none');
console.log('\nUNPLAYED:', plan.unplayed.map((u) => `${u.showId} ${Math.round(u.remainingSec / 60)}m`).join(', ') || 'none');
console.log('SUMMARY:', JSON.stringify(summarizeDay(plan)));
const ids = plan.entries.filter((e) => e.kind === 'clip').map((e) => e.showId); console.log(`REPEATS: ${ids.length - new Set(ids).size} clips used twice in the day`);
