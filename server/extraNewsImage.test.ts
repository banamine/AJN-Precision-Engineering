import assert from 'node:assert/strict';
import { parseRssItems, pickItemImage, cleanImageUrl, EXTRA_FEEDS } from './extraNews.ts';

const feed = EXTRA_FEEDS[2];
const NOW = Date.parse('2026-12-10T12:00:00Z');
const item = (inner: string) => `<item><title>Story</title><link>https://a.test/s</link><pubDate>Thu, 10 Dec 2026 10:00:00 GMT</pubDate>${inner}</item>`;

assert.equal(pickItemImage(item('<media:content url="https://i.test/a.jpg" medium="image" width="300"/><media:content url="https://i.test/b.jpg" medium="image" width="900"/>')), 'https://i.test/b.jpg');
assert.equal(pickItemImage(item('<media:thumbnail url="https://i.test/t.jpg"/>')), 'https://i.test/t.jpg');
assert.equal(pickItemImage(item('<media:content url="https://i.test/v.mp4" type="video/mp4"/>')), undefined);
assert.equal(pickItemImage(item('<enclosure url="https://i.test/e.jpg" type="image/jpeg" length="1"/>')), 'https://i.test/e.jpg');
assert.equal(pickItemImage(item('<description><![CDATA[<p><img src="https://i.test/d.jpg?x=1&amp;y=2" /></p>]]></description>')), 'https://i.test/d.jpg?x=1&y=2');
assert.equal(pickItemImage(item('<description>&lt;img src=&quot;https://i.test/enc.jpg&quot;&gt;</description>')), 'https://i.test/enc.jpg');
assert.equal(pickItemImage(item('<media:content url="http://i.test/a.jpg" medium="image"/>')), undefined, 'http rejected');
assert.equal(pickItemImage(item('<description><img src="https://i.test/pixel.png"></description>')), undefined);
assert.equal(cleanImageUrl('https://i.test/logo.png'), undefined);
const parsed = parseRssItems(`<rss><channel>${item('<media:content url="https://i.test/p.jpg" medium="image"/>')}</channel></rss>`, feed, NOW);
assert.equal(parsed.length, 1);
assert.equal(parsed[0].image, 'https://i.test/p.jpg');
const noPic = parseRssItems(`<rss><channel>${item('')}</channel></rss>`, feed, NOW);
assert.ok(!('image' in noPic[0]));
console.log('extraNewsImage: ok');
