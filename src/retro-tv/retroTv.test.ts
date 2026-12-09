/* Run: npx tsx src/retro-tv/retroTv.test.ts */
import assert from 'node:assert/strict';
import { parseRetroJson } from './data';
import { ChannelCursor, channelsFor, decadeForKey, shuffled, stepIndex } from './order';

const vid = (n: number) => `vid${String(n).padStart(8, '0')}`;
const file = JSON.stringify({ built: '2026-12-09T01:00:00Z', decades: [
  { id: '1980s', channels: [{ kind: 'music', years: { '1984': [vid(1), vid(2), vid(1), 'short'], '1985': [vid(3)] } }, { kind: 'drama', years: { '1983': [vid(4)] } }, { kind: 'bogus', years: {} }] },
  { id: '1950s', channels: [{ kind: 'cartoons', years: { '1955': [vid(5)] } }] },
  { id: '3000s', channels: [] }] });
const r = parseRetroJson(file);
assert.equal(r.error, null);
assert.deepEqual(r.decades.map((d) => d.id), ['1950s', '1980s']);                         // sorted by decade, unknown decade dropped
const eighties = r.decades[1];
assert.deepEqual(eighties.channels.map((c) => c.kind), ['mix', 'drama', 'music']);          // Everything first, then fixed kind order
assert.equal(eighties.channels[0].clips.length, 4);                                         // mix holds all of the decade
assert.equal(eighties.channels[2].clips.length, 3);                                         // duplicate + bad id dropped
assert.equal(eighties.channels[2].clips[0].title, '1984 · Music');
assert.equal(r.skipped, 4);                                                                 // dup, bad id, bogus kind, 3000s
assert.ok(parseRetroJson('<html>').error?.includes('not valid JSON'));
assert.ok(parseRetroJson('{"decades":[]}').error?.includes('no playable clips'));
assert.ok(parseRetroJson('{"nope":1}').error?.includes('decades'));

assert.deepEqual(shuffled([1, 2, 3, 4, 5, 6], 7), shuffled([1, 2, 3, 4, 5, 6], 7));        // same seed, same order
assert.deepEqual([...shuffled([1, 2, 3, 4, 5, 6], 99)].sort(), [1, 2, 3, 4, 5, 6]);       // nothing lost or invented
assert.equal(channelsFor(eighties, new Set()).length, 3);
assert.deepEqual(channelsFor(eighties, new Set(['music'])).map((c) => c.kind), ['music']);
assert.equal(channelsFor(eighties, new Set(['news'])).length, 0);
assert.equal(stepIndex(0, 3, -1), 2); assert.equal(stepIndex(2, 3, 1), 0); assert.equal(stepIndex(0, 0, 1), 0);
assert.equal(decadeForKey('1'), '1950s'); assert.equal(decadeForKey('7'), '2010s'); assert.equal(decadeForKey('0'), null); assert.equal(decadeForKey('x'), null);

const cur = new ChannelCursor(1); const ch = eighties.channels[1]; // drama: 1 clip would not wrap, use music
const mus = eighties.channels[2];
const seen = [cur.current(mus).vid, cur.advance(mus).vid, cur.advance(mus).vid, cur.advance(mus).vid];
assert.equal(seen[0], seen[3]);                                                             // 3 clips: wraps round
assert.notEqual(seen[0], seen[1]);
console.log('retro tv OK');
