import assert from 'node:assert/strict';
import { htmlToText, pscChapters, noteChapters, episodeDateLabel } from './src/utils/episodeInfo';
import { buildState, formatPublished, toPrograms } from './server/podcasts';
import { episodeInfo } from './server/episodeNote';

assert.equal(htmlToText('<p>One &amp; two</p><ul><li>It&rsquo;s here</li></ul><script>bad()</script>'), 'One & two\n• It’s here');
assert.equal(htmlToText('<p>keep</p><p>see archive.org</p>'), 'keep');
assert.deepEqual(pscChapters('<psc:chapter start="00:00:00.000" title="Open"/><psc:chapter start="00:12:30" title="Next"/>'), [{ start: 0, title: 'Open' }, { start: 750, title: 'Next' }]);
assert.deepEqual(noteChapters('(00:00) Intro\n05:10 - Guest\n1:02:03 Close\n10:00 AM ET live').map((c) => c.start), [0, 310, 3723]);
assert.deepEqual(noteChapters('00:00 Intro\n01:00 Only two'), []);
assert.equal(noteChapters('00:00 a\n01:00 b\n02:00 c\n59:00 d', 600).length, 3);   // past the end is dropped

// Denver days: 05:00 UTC on Dec 9 is still Dec 8 in Denver
const pub = Date.parse('2026-12-09T05:00:00Z');
assert.equal(formatPublished(pub), 'Dec 8, 2026');
assert.equal(episodeDateLabel(pub, Date.parse('2026-12-09T06:00:00Z')), 'Today · Tuesday, Dec 8');
assert.equal(episodeDateLabel(pub, Date.parse('2026-12-09T18:00:00Z')), 'Yesterday · Tuesday, Dec 8');

const source = { id: 'demo', name: 'Demo', feedUrl: 'https://x/f', expectTitle: 'Demo', enabled: true };
const long = 'word '.repeat(200);
const st = buildState(source, { head: '<title>Demo</title>', items: [`<item><title>E</title><guid>g</guid><pubDate>Tue, 08 Dec 2026 10:00:00 GMT</pubDate><enclosure url="https://x/a.mp3" type="audio/mpeg"/><description>short</description><content:encoded><![CDATA[<p>${long}</p><p>00:00 A</p><p>01:00 B</p><p>02:00 C</p>]]></content:encoded></item>`] }, new Date('2026-12-09T00:00:00Z'));
const info = episodeInfo(st, st.episodes[0]);
assert.ok(info.notes.length > 900); assert.equal(info.chapters.length, 3); assert.equal(info.partial, false);
assert.ok(!JSON.stringify(toPrograms(st, 'audio-podcasts')).includes('01:00 B'));   // notes stay out of the guide
console.log('episode info OK');
