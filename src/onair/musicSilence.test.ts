import test from 'node:test';
import assert from 'node:assert/strict';
import { musicSilenceVerdict, MUSIC_KICK_AFTER_MS, MUSIC_FAIL_AFTER_MS } from './musicSilence';

const base = { expected: true, currentTime: 0, lastTime: 0, lastAdvanceMs: 1000, nowMs: 1000, kicked: false };
test('a song that is advancing is fine', () => assert.equal(musicSilenceVerdict({ ...base, currentTime: 12, lastTime: 11, nowMs: 60000 }), 'ok'));
test('a short quiet spell is left alone', () => assert.equal(musicSilenceVerdict({ ...base, nowMs: 1000 + MUSIC_KICK_AFTER_MS - 1 }), 'ok'));
test('quiet past the nudge point: nudge play() once', () => {
  assert.equal(musicSilenceVerdict({ ...base, nowMs: 1000 + MUSIC_KICK_AFTER_MS }), 'kick');
  assert.equal(musicSilenceVerdict({ ...base, nowMs: 1000 + MUSIC_KICK_AFTER_MS, kicked: true }), 'ok');
});
test('quiet past the fail point: report the song as failed', () => assert.equal(musicSilenceVerdict({ ...base, nowMs: 1000 + MUSIC_FAIL_AFTER_MS, kicked: true }), 'fail'));
test('nothing is expected (podcast, idle, hidden tab): never fails', () => assert.equal(musicSilenceVerdict({ ...base, expected: false, nowMs: 999999 }), 'ok'));
test('a longer fail point can be passed in (podcasts)', () => {
  assert.equal(musicSilenceVerdict({ ...base, nowMs: 1000 + MUSIC_FAIL_AFTER_MS, kicked: true, failAfterMs: 30000 }), 'ok');
  assert.equal(musicSilenceVerdict({ ...base, nowMs: 1000 + 30000, kicked: true, failAfterMs: 30000 }), 'fail');
});
