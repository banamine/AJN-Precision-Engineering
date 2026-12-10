import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTcJson } from './data';
import { clampPage, matchEpisodes, pageCount, pageOfIndex, pageSlice, PAGE_SIZE, tidyTitle } from './episodeTitles';

let n = 0; const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name); };

t('strips the repeated Tucker prefix', () => {
  assert.equal(tidyTitle("Tucker: Where are the '+' people?"), "Where are the '+' people?");
  assert.equal(tidyTitle('Tucker Carlson: The Biden admin is incentivizing bad behavior'), 'The Biden admin is incentivizing bad behavior');
  assert.equal(tidyTitle('Tucker Carlson - Something happened here'), 'Something happened here');
  assert.equal(tidyTitle("'Tucker Carlson Tonight': Big night"), 'Big night');
  assert.equal(tidyTitle("Tucker Carlson's 'Final Exam': Bream vs. Jenkins"), "'Final Exam': Bream vs. Jenkins");
});
t('keeps titles where Tucker is not a leading label', () => {
  for (const s of ["Economist to Tucker: Biden's 'reckless policy' will put Americans 'underwater'", 'Tucker Asks Putin: why', 'Tucker Carlson Tonight returns', 'Tucker on Epstein Cover-Up: new', 'Why We Founded Tucker Carlson Network', 'Steyn: For PC reasons we weren’t told truth']) assert.equal(tidyTitle(s), s);
});
t('strips a trailing channel tag, capitalises after a strip, never returns something empty or tiny', () => {
  assert.equal(tidyTitle('Big news today | Tucker Carlson'), 'Big news today');
  assert.equal(tidyTitle('Tucker: iran talks'), 'Iran talks');
  assert.equal(tidyTitle('Tucker: Hi'), 'Tucker: Hi');
  assert.equal(tidyTitle('Tucker:'), 'Tucker:');
  assert.equal(tidyTitle('  plain title  '), 'plain title');
});
t('paging: pages of 50', () => {
  assert.equal(PAGE_SIZE, 50); assert.equal(pageCount(0), 1); assert.equal(pageCount(50), 1); assert.equal(pageCount(51), 2); assert.equal(pageCount(3142), 63);
  const rows = Array.from({ length: 120 }, (_, i) => i);
  assert.equal(pageSlice(rows, 0).length, 50); assert.equal(pageSlice(rows, 2).length, 20); assert.deepEqual(pageSlice(rows, 2)[0], 100);
  assert.equal(clampPage(-3, 120), 0); assert.equal(clampPage(9, 120), 2); assert.equal(pageOfIndex(99), 1); assert.equal(pageOfIndex(100), 2);
  assert.deepEqual(pageSlice(rows, 99), pageSlice(rows, 2));   // out-of-range page = last page
});
t('search: every word, tidy title, keeps order', () => {
  const rows = [{ title: 'Tucker: Iran talks fail' }, { title: 'Putin on Iran' }, { title: 'Tucker: Ukraine' }];
  assert.deepEqual(matchEpisodes(rows, 'iran', true).map((r) => r.title), ['Tucker: Iran talks fail', 'Putin on Iran']);
  assert.deepEqual(matchEpisodes(rows, 'iran fail', true).length, 1);
  assert.equal(matchEpisodes(rows, 'tucker', true).length, 0);    // the stripped prefix is not searchable when tidy
  assert.equal(matchEpisodes(rows, 'tucker', false).length, 2);
  assert.equal(matchEpisodes(rows, '   ', true).length, 3);
});
const real = (f: string) => { try { return readFileSync(new URL(`../../public/${f}`, import.meta.url), 'utf8'); } catch { return null; } };
const tucker = real('tucker_tv.json'), kyle = real('kyle_seraphin_tv.json');
t('Tucker data: nothing lost or emptied by tidying; most prefixes go', () => {
  if (!tucker) return console.log('skip (no public/tucker_tv.json)');
  const w = parseTcJson(tucker, 'tucker_tv.json'); assert.equal(w.error, null);
  const eps = w.shows.flatMap((s) => s.episodes); assert.ok(eps.length > 4000);
  let changed = 0; for (const e of eps) { const x = tidyTitle(e.title); assert.ok(x.length >= 4); if (x !== e.title) changed++; }
  assert.ok(changed > 900, `changed ${changed}`);
  assert.ok(eps.filter((e) => /^Tucker(?: Carlson)?:\s/.test(tidyTitle(e.title))).length === 0);
});
t('Kyle Seraphin data: 3 shows under one person, every episode embed-verified, none members-only', () => {
  if (!kyle) return console.log('skip (no public/kyle_seraphin_tv.json)');
  const w = parseTcJson(kyle, 'kyle_seraphin_tv.json'); assert.equal(w.error, null);
  assert.deepEqual(w.shows.map((s) => s.title).sort(), ['Past live shows', 'Shorts', 'Videos']);
  assert.ok(w.shows.every((s) => s.source === 'Kyle Seraphin'));
  const raw = JSON.parse(kyle) as { shows: Array<{ seasons: Array<{ episodes: Array<{ embed_verified?: boolean }> }> }> };
  assert.ok(raw.shows.every((s) => s.seasons.every((se) => se.episodes.every((e) => e.embed_verified === true))));
  assert.ok(new Set(w.shows.flatMap((s) => s.episodes.map((e) => e.vid))).size === w.shows.reduce((a, s) => a + s.episodes.length, 0));   // no video twice
});
t('the three sources the Podcasters drawer maps to people (ClassicTvPage TUCKER_VARIANT.people) are exactly the sources in the data', () => {
  const want = ['Kyle Seraphin', 'Tucker Carlson Network', 'Tucker Carlson Tonight (Fox News)'];
  const got = new Set<string>(); for (const f of [tucker, kyle]) { if (f) for (const s of parseTcJson(f).shows) got.add(s.source); }
  if (tucker && kyle) assert.deepEqual([...got].sort(), want);
  const page = readFileSync(new URL('./ClassicTvPage.tsx', import.meta.url), 'utf8');
  for (const w of want) assert.ok(page.includes(`'${w}':`), `ClassicTvPage people map is missing ${w}`);
});
console.log(`${n} groups passed`);
