import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { pickLatestFullShows, pickNewerHours } from './src/utils/latestFullShows';
import { HomeView } from './src/components/HomeView';

const H = 'https://archive.alexjoneslive.com/rss';
const it = (id: string, file: string, mediaType = 'audio', title = '') => ({ id, url: `${H}/${file}`, mediaType, title });
const alex = [it('a1', '20261008_Thu_Alex.mp3'), it('a2', '20261009_Fri_Alex.mp3'), it('a3', '20261003_Sat_Alex-Special.mp3'),
  it('hr', '20261009_Fri_Alex-Hr1.mp3'), it('vid', '20261010_Sat_Alex.m4v', 'video'), it('bad', '20261399_Fri_Alex.mp3')];
const war = [it('w1', '20261009_Fri_WarRoom.mp3'), it('w0', '20261002_Fri_WarRoom.mp3')];
let r = pickLatestFullShows({ Alex: alex, WarRoom: war });
assert.deepEqual(r.map((s) => [s.showSlug, s.id, s.airDate]), [['alex-jones', 'a2', '2026-10-09'], ['war-room', 'w1', '2026-10-09']]); // newest whole show; hours/video/bad dates ignored
assert.equal(r[0].dayKind, 'weekday');
// when the feed rolls to a new day the buttons follow, with no code change
r = pickLatestFullShows({ Alex: [...alex, it('a4', '20261010_Sat_Alex-Special.mp3')], WarRoom: [...war, it('w2', '20261012_Mon_WarRoom.mp3')] });
assert.equal(r[0].id, 'a4'); assert.equal(r[0].dayKind, 'special'); assert.match(r[0].kindLabel, /SPECIAL/);
assert.equal(r[1].id, 'w2');
// a show with nothing usable is absent, never invented
assert.deepEqual(pickLatestFullShows({ Alex: [], WarRoom: war }).map((s) => s.showSlug), ['war-room']);
assert.deepEqual(pickLatestFullShows({}), []);

// Hours newer than the newest whole show: today's hours lead (earliest first); video, bad dates and duplicate hours are ignored.
{
  const hrs = [it('h3', '20261010_Sat_Alex-Hr3.mp3'), it('h1', '20261010_Sat_Alex-Hr1.mp3'), it('h2', '20261010_Sat_Alex-Hr2.mp3'), it('h2dup', '20261010_Sat_Alex-Hr2.mp3'),
    it('hv', '20261010_Sat_Alex-Hr4.m4v', 'video'), it('hbad', '20261399_Fri_Alex-Hr1.mp3'), it('wr', '20261008_Thu_WarRoom-Hr1.mp3')];
  const full = pickLatestFullShows({ Alex: alex, WarRoom: war });          // Alex a2 = Oct 9, WarRoom w1 = Oct 9
  const h = pickNewerHours(hrs, full, '2026-10-10');
  assert.equal(h.length, 1);                                               // War Room hours (Oct 8) are older than its whole show (Oct 9): not shown
  assert.equal(h[0].showSlug, 'alex-jones'); assert.equal(h[0].airDate, '2026-10-10'); assert.equal(h[0].isToday, true);
  assert.deepEqual(h[0].hours.map((x) => [x.hour, x.id]), [[1, 'h1'], [2, 'h2'], [3, 'h3']]);
  assert.equal(pickNewerHours(hrs, full, '2026-10-11')[0].isToday, false);
  assert.deepEqual(pickNewerHours(hrs, pickLatestFullShows({ Alex: [...alex, it('a5', '20261010_Sat_Alex-Special.mp3')], WarRoom: war }), '2026-10-10'), []); // the whole show for that day exists: it wins
  assert.deepEqual(pickNewerHours(hrs, [], null).map((x) => x.showSlug).sort(), ['alex-jones', 'war-room']);   // no whole show at all: hours still shown
  assert.deepEqual(pickNewerHours([], full, null), []);
}
// Home still renders (shortcuts load client-side, nothing breaks on first paint)
const html = renderToStaticMarkup(createElement(HomeView, { onNavigate() {}, onPlayProgram() {}, nowPlaying: null, recentlyPlayed: [], onResumeRecentlyPlayed() {} } as any));
assert.match(html, /PLAY FULL SHOW/); assert.match(html, /DRIVE PLAY/);
console.log('latest full shows: all passed');
