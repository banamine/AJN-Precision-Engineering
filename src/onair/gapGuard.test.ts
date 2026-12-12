import assert from 'node:assert/strict';
import { gapStep, newGapState, endedTooEarly, GAP_KICK_MS, GAP_FILL_MS, GAP_BACKUP_MS, GAP_FILL_FAILOVER_MS } from './gapGuard';

const live = { expected: true, dead: false, failover: false };
const dead = { expected: true, dead: true, failover: false };
let s = newGapState();
assert.equal(gapStep(s, { ...live, nowMs: 0 }), 'ok');
// silence escalates kick -> fill -> backup, each once
assert.equal(gapStep(s, { ...dead, nowMs: 1000 }), 'ok');
assert.equal(gapStep(s, { ...dead, nowMs: 1000 + GAP_KICK_MS }), 'kick');
assert.equal(gapStep(s, { ...dead, nowMs: 1000 + GAP_KICK_MS + 500 }), 'ok');
assert.equal(gapStep(s, { ...dead, nowMs: 1000 + GAP_FILL_MS }), 'fill');
assert.equal(gapStep(s, { ...dead, nowMs: 1000 + GAP_FILL_MS + 500 }), 'ok');
assert.equal(gapStep(s, { ...dead, nowMs: 1000 + GAP_BACKUP_MS }), 'backup');
assert.equal(gapStep(s, { ...dead, nowMs: 1000 + GAP_BACKUP_MS + 5000 }), 'ok');
// sound coming back resets the ladder
assert.equal(gapStep(s, { ...live, nowMs: 30000 }), 'ok');
assert.equal(gapStep(s, { ...dead, nowMs: 31000 }), 'ok');
assert.equal(gapStep(s, { ...dead, nowMs: 31000 + GAP_KICK_MS }), 'kick');
// not expected (hidden tab, last seconds of a block) never fires
s = newGapState();
for (let t = 0; t < 60000; t += 1000) assert.equal(gapStep(s, { expected: false, dead: true, failover: false, nowMs: t }), 'ok');
// engine-muted failover fills quickly (the 2026-12-12 silent concert)
s = newGapState();
assert.equal(gapStep(s, { expected: true, dead: true, failover: true, nowMs: 0 }), 'ok');
assert.equal(gapStep(s, { expected: true, dead: true, failover: true, nowMs: GAP_FILL_FAILOVER_MS }), 'fill');
// worst case: silence never lasts past the backup threshold without a verdict
s = newGapState(); const seen: string[] = [];
for (let t = 0; t <= GAP_BACKUP_MS + 1000; t += 250) { const v = gapStep(s, { ...dead, nowMs: t }); if (v !== 'ok') seen.push(v); }
assert.deepEqual(seen, ['kick', 'fill', 'backup']);
// early end rule: concert ended at 38 min of 71 -> fill; near the exit -> normal handover
assert.equal(endedTooEarly(32 * 60000 + 52000), true);
assert.equal(endedTooEarly(45000), false);
assert.equal(endedTooEarly(null), false);
console.log('gapGuard tests passed');
