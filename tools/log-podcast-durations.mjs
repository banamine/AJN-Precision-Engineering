// Run locally from the repo root: node tools/log-podcast-durations.mjs
// Logs one day of real episode durations for the daily-loop feeds. Read-only; writes podcast-durations-<date>.json.
import { readFileSync, writeFileSync } from 'node:fs';
const FEED_FIELDS = ['feedUrl', 'rssUrl', 'feed', 'url'];
const raw = JSON.parse(readFileSync(new URL('../src/data/podcastSources.json', import.meta.url), 'utf8'));
const sources = Array.isArray(raw) ? raw : raw.sources; // the file is { version, ..., sources: [...] }
const loop = sources
  .filter((s) => s.enabled !== false && s.dailyMode !== 'exclude' && typeof s.dailyPriority === 'number')
  .sort((a, b) => a.dailyPriority - b.dailyPriority);
const toSec = (v) => {
  if (!v) return null;
  const p = String(v).trim().split(':').map(Number);
  if (p.some(Number.isNaN)) return null;
  return p.length === 1 ? p[0] : p.length === 2 ? p[0] * 60 + p[1] : p[0] * 3600 + p[1] * 60 + p[2];
};
const rows = [];
for (const s of loop) {
  const url = FEED_FIELDS.map((f) => s[f]).find(Boolean);
  const row = { name: s.name ?? s.id, priority: s.dailyPriority, url: url ?? null, newestPubDate: null, durationSec: null, error: null };
  try {
    if (!url) throw new Error('no feed url field found');
    const xml = await (await fetch(url, { headers: { 'user-agent': 'AJN-duration-log' } })).text();
    const item = xml.split(/<item[\s>]/i)[1] ?? '';
    row.newestPubDate = (item.match(/<pubDate>([^<]+)<\/pubDate>/i) ?? [])[1] ?? null;
    row.durationSec = toSec((item.match(/<itunes:duration>([^<]+)<\/itunes:duration>/i) ?? [])[1]);
  } catch (e) { row.error = String(e.message ?? e); }
  rows.push(row);
}
const known = rows.filter((r) => r.durationSec !== null);
const out = { date: new Date().toISOString(), shows: rows.length, withDuration: known.length, totalMinutes: Math.round(known.reduce((a, r) => a + r.durationSec, 0) / 60), rows };
const file = `podcast-durations-${out.date.slice(0, 10)}.json`;
writeFileSync(file, JSON.stringify(out, null, 2));
console.log(`${file}: ${out.withDuration}/${out.shows} shows with duration, ${out.totalMinutes} min total`);
