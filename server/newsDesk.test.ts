import assert from 'node:assert/strict';
import { buildDesk, parseFeed } from './newsDesk';
import desk from './newsDeskChannels.json';

const feed = (items: Array<[string, string, string, string?]>) => `<feed>${items.map(([id, t, p, href]) => `<entry><yt:videoId>${id}</yt:videoId><title>${t}</title><link rel="alternate" href="${href ?? 'https://www.youtube.com/watch?v=' + id}"/><published>${p}</published></entry>`).join('')}</feed>`;
const e = parseFeed(feed([['aaaaaaaaaaa', 'Senate hearing &amp; more', '2026-12-08T00:00:00+00:00'], ['bbbbbbbbbbb', 'A short', '2026-12-08T00:00:00+00:00', 'https://www.youtube.com/shorts/bbbbbbbbbbb'], ['bad', 'x', '2026-12-08T00:00:00+00:00']]));
assert.equal(e.length, 2); assert.equal(e[0].title, 'Senate hearing & more'); assert.equal(e[1].short, true);

const now = Date.parse('2026-12-09T12:00:00Z');
const firstClip = desk.clipOutlets[0]; const firstLive = desk.live[0]; const deadLive = desk.live[1];
const newId = 'ccccccccccc';
const f = async (url: string): Promise<Response> => {
  const u = decodeURIComponent(url);
  if (u.includes('/oembed')) {
    if (u.includes(deadLive.videoId)) return new Response('', { status: 404 });
    if (u.includes(newId)) return new Response(JSON.stringify({ title: 'LIVE: new id' }), { status: 200 });
    return new Response(JSON.stringify({ title: 'LIVE: ok now' }), { status: 200 });
  }
  if (u.includes(firstClip.channelId)) return new Response(feed([['ddddddddddd', 'Committee hearing on tariffs', '2026-12-09T10:00:00+00:00'], ['eeeeeeeeeee', 'WATCH LIVE: old stream', '2026-12-09T09:00:00+00:00'], ['fffffffffff', 'Too old', '2026-10-01T00:00:00+00:00']]), { status: 200 });
  if (u.includes(deadLive.channelId)) return new Response(feed([[newId, 'LIVE: restarted', '2026-12-09T09:00:00+00:00']]), { status: 200 });
  return new Response('', { status: 500 });
};
const r = await buildDesk(f as never, now);
const mine = r.clips.filter((c) => c.outlet === firstClip.name && !c.live);
assert.equal(mine.length, 1, 'old live title and 30+ day old clip are left out'); assert.equal(mine[0].section, 'hearing'); assert.equal(mine[0].unknownLen, true);
assert.ok(r.clips.find((c) => c.vid === firstLive.videoId && c.live && c.section === 'live'), 'a live id that still embeds stays');
assert.ok(r.clips.find((c) => c.vid === newId && c.live), 'a dead live id is replaced by the channel newest LIVE entry');
assert.ok(!r.clips.find((c) => c.vid === deadLive.videoId), 'the dead id is not listed');
assert.ok(r.errors.length > 0, 'outlets with a failing feed are reported, not hidden');
assert.equal(r.clips[r.clips.length - 1].live, true, 'live streams sort last');
console.log('newsDesk tests passed');
