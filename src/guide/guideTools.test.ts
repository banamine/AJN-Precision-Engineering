import { matchesTitle, bookmarkId } from './guideTools';
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { console.error('FAIL', m, a, b); process.exit(1); } };

eq(matchesTitle('', 'News Channel', ['Show 1']), true, 'empty query matches');
eq(matchesTitle('news show', 'News Channel', ['Show 1']), true, 'matching query words');
eq(matchesTitle('sports show', 'News Channel', ['Show 1']), false, 'non-matching query words');
eq(matchesTitle('show 1 news', 'News Channel', ['Show 1']), true, 'word order independence');
eq(bookmarkId('live-tv', 'ch1', 'p1'), 'guide:live-tv:ch1:p1', 'bookmarkId stable');

console.log('guideTools tests OK');
