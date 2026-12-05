import test from 'node:test';
import assert from 'node:assert/strict';
import { deadAirStep, newDeadAirState, DEAD_AIR_HOLD_MS, DEAD_AIR_FORCE_MS, DEAD_AIR_TAIL_SEC } from './deadAir';

const base = { levelDb: -70, nowMs: 0, remainingSec: 60, standbyReady: true, tapLive: true };
const heardState = () => { const s = newDeadAirState('k'); deadAirStep(s, { ...base, levelDb: -20, nowMs: 0 }); return s; };

test('sustained silence in the tail of a heard episode: skip', () => {
  const s = heardState();
  assert.equal(deadAirStep(s, { ...base, nowMs: 1000 }), 'ok');
  assert.equal(deadAirStep(s, { ...base, nowMs: 1000 + DEAD_AIR_HOLD_MS - 1 }), 'ok');
  assert.equal(deadAirStep(s, { ...base, nowMs: 1000 + DEAD_AIR_HOLD_MS }), 'skip');
});
test('a sound in between restarts the count', () => {
  const s = heardState();
  deadAirStep(s, { ...base, nowMs: 1000 });
  deadAirStep(s, { ...base, levelDb: -30, nowMs: 3000 });
  assert.equal(deadAirStep(s, { ...base, nowMs: 5000 }), 'ok');
  assert.equal(deadAirStep(s, { ...base, nowMs: 5000 + DEAD_AIR_HOLD_MS }), 'skip');
});
test('silence in the middle of the show (outside the tail) is never cut', () => {
  const s = heardState();
  deadAirStep(s, { ...base, remainingSec: DEAD_AIR_TAIL_SEC + 1, nowMs: 1000 });
  assert.equal(deadAirStep(s, { ...base, remainingSec: DEAD_AIR_TAIL_SEC + 1, nowMs: 60000 }), 'ok');
});
test('an episode never heard at a normal level (unreadable source) never skips', () => {
  const s = newDeadAirState('k');
  deadAirStep(s, { ...base, nowMs: 0 });
  assert.equal(deadAirStep(s, { ...base, nowMs: 60000 }), 'ok');
});
test('tap not live: never skips and resets the count', () => {
  const s = heardState();
  deadAirStep(s, { ...base, nowMs: 1000 });
  assert.equal(deadAirStep(s, { ...base, tapLive: false, nowMs: 60000 }), 'ok');
  assert.equal(deadAirStep(s, { ...base, nowMs: 60001 }), 'ok');
});
test('unknown or infinite duration: never skips', () => {
  const s = heardState();
  deadAirStep(s, { ...base, remainingSec: null, nowMs: 1000 });
  assert.equal(deadAirStep(s, { ...base, remainingSec: null, nowMs: 60000 }), 'ok');
  assert.equal(deadAirStep(s, { ...base, remainingSec: Infinity, nowMs: 61000 }), 'ok');
});
test('next deck not ready: wait, then go anyway after the force time', () => {
  const s = heardState();
  deadAirStep(s, { ...base, standbyReady: false, nowMs: 1000 });
  assert.equal(deadAirStep(s, { ...base, standbyReady: false, nowMs: 1000 + DEAD_AIR_HOLD_MS }), 'ok');
  assert.equal(deadAirStep(s, { ...base, standbyReady: false, nowMs: 1000 + DEAD_AIR_FORCE_MS }), 'skip');
});
