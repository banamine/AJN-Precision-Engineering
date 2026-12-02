import assert from 'node:assert/strict';
import { TRACK_MIX_MS, TRACK_PREP_MS, mixedLengthsMs, trackMixDecision, trackMixGains } from './trackMix';

const base = { remainingMs: 60000, hasNext: true, msToBlockExit: 300000, mixing: false, prepared: false, spareReady: false };
// waits while the song is far from its end
assert.equal(trackMixDecision(base), 'wait');
// prepares inside the prep window, once
assert.equal(trackMixDecision({ ...base, remainingMs: TRACK_PREP_MS - 1 }), 'prep');
assert.equal(trackMixDecision({ ...base, remainingMs: TRACK_PREP_MS - 1, prepared: true }), 'wait');
// starts only when prepared AND the spare can play through
assert.equal(trackMixDecision({ ...base, remainingMs: TRACK_MIX_MS, prepared: true, spareReady: false }), 'wait');
assert.equal(trackMixDecision({ ...base, remainingMs: TRACK_MIX_MS, prepared: true, spareReady: true }), 'start');
// never during a blend, without a next song, or with a bad duration
assert.equal(trackMixDecision({ ...base, remainingMs: 1000, prepared: true, spareReady: true, mixing: true }), 'wait');
assert.equal(trackMixDecision({ ...base, remainingMs: 1000, prepared: true, spareReady: true, hasNext: false }), 'wait');
assert.equal(trackMixDecision({ ...base, remainingMs: NaN, prepared: true, spareReady: true }), 'wait');
assert.equal(trackMixDecision({ ...base, remainingMs: 0, prepared: true, spareReady: true }), 'wait');
// leaves the block exit to the engine
assert.equal(trackMixDecision({ ...base, remainingMs: 1000, prepared: true, spareReady: true, msToBlockExit: TRACK_MIX_MS + 2000 }), 'wait');
assert.equal(trackMixDecision({ ...base, remainingMs: 1000, prepared: true, spareReady: true, msToBlockExit: null }), 'start');
// gains: constant power, endpoints exact
for (const t of [0, 1000, 2500, 4000, 5000]) { const g = trackMixGains(t); assert.ok(Math.abs(g.incoming ** 2 + g.outgoing ** 2 - 1) < 1e-9, `power at ${t}`); }
assert.deepEqual([trackMixGains(0).incoming, trackMixGains(0).outgoing, trackMixGains(0).done], [0, 1, false]);
assert.deepEqual([trackMixGains(TRACK_MIX_MS).incoming, trackMixGains(TRACK_MIX_MS).outgoing, trackMixGains(TRACK_MIX_MS).done], [1, 0, true]);
assert.equal(trackMixGains(99999).done, true);
// engine lengths: every song but the last is shorter by one blend; very short songs untouched
assert.deepEqual(mixedLengthsMs([200000, 180000, 240000]), [195000, 175000, 240000]);
assert.deepEqual(mixedLengthsMs([8000, 200000]), [8000, 200000]);
assert.deepEqual(mixedLengthsMs([]), []);
console.log('trackMix tests passed');
