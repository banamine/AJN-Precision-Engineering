import assert from 'node:assert/strict';
import { layoutShowLoop, denverMidnight } from './server/podcastShowLoop';
const H = 3_600_000;
const ep = (id: string, pub: string, mins: number) => ({ id, title: id, mediaUrl: id, metadata: { airedUtc: pub, durationSeconds: mins * 60 } }) as any;
const day = (out: any[], from: number) => out.filter((p) => Date.parse(p.startTimeUtc) >= from && Date.parse(p.startTimeUtc) < from + 23 * H);
const now = new Date('2026-12-08T20:00:00Z');
const mid = denverMidnight(now.getTime());
assert.equal(new Date(mid).toISOString(), '2026-12-08T07:00:00.000Z', 'winter midnight');
assert.equal(new Date(denverMidnight(Date.parse('2027-06-10T12:00:00Z'))).toISOString(), '2027-06-10T06:00:00.000Z', 'summer midnight');
assert.equal(new Date(denverMidnight(Date.parse('2027-03-14T20:00:00Z'))).toISOString(), '2027-03-14T07:00:00.000Z', 'spring-forward day');
// 7-day set, newest first, repeating; a 20-day-old episode never airs
let out = day(layoutShowLoop([ep('new', '2026-12-07T12:00:00Z', 60), ep('mid', '2026-12-04T12:00:00Z', 60), ep('old', '2026-11-18T12:00:00Z', 60)], now), mid);
assert.deepEqual(out.slice(0, 4).map((p) => p.mediaUrl), ['new', 'mid', 'new', 'mid']);
// nothing in 7 days: the newest repeats
out = day(layoutShowLoop([ep('last', '2026-11-20T12:00:00Z', 60), ep('older', '2026-11-13T12:00:00Z', 60)], now), mid);
assert.ok(out.every((p) => p.mediaUrl === 'last' && p.metadata.stackTier === 'replay-newest'));
// published mid-day (10:30 into a 60-minute slot): the slot on air finishes, the new one is next
out = day(layoutShowLoop([ep('fresh', new Date(mid + 10.5 * H).toISOString(), 60), ep('a', '2026-12-06T12:00:00Z', 60)], now), mid);
assert.equal(out[10].mediaUrl, 'a'); assert.equal(out[11].mediaUrl, 'fresh'); assert.equal(Date.parse(out[11].startTimeUtc), mid + 11 * H);
// promos are skipped when there is a longer episode
out = day(layoutShowLoop([ep('promo', '2026-12-08T01:00:00Z', 2), ep('full', '2026-12-07T01:00:00Z', 60)], now), mid);
assert.ok(out.every((p) => p.mediaUrl === 'full'));
assert.deepEqual(layoutShowLoop([], now), []);
console.log('PASS podcast show loop');
