import assert from 'node:assert/strict';
import { canOpen, LEAD_SEC, MIN_CLOSED_SEC, nextIndex, parseVideoId, shouldClose } from './engine';

let n = 0; const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name); };
{
  t('closes inside the lead window, not before', () => {
    assert.equal(shouldClose({ duration: 100, time: 100 - LEAD_SEC - 1, maxPlaySec: 0 }), false);
    assert.equal(shouldClose({ duration: 100, time: 100 - LEAD_SEC, maxPlaySec: 0 }), true);
  });
  t('closes at the max play time on a long clip', () => {
    assert.equal(shouldClose({ duration: 2216, time: 89, maxPlaySec: 90 }), false);
    assert.equal(shouldClose({ duration: 2216, time: 90, maxPlaySec: 90 }), true);
  });
  t('ignores an unknown duration', () => {
    assert.equal(shouldClose({ duration: 0, time: 0, maxPlaySec: 0 }), false);
  });
  t('opens only when closed long enough AND the next clip is playing', () => {
    assert.equal(canOpen({ closedForSec: MIN_CLOSED_SEC, nextState: 1, nextTime: 0.7 }), true);
    assert.equal(canOpen({ closedForSec: MIN_CLOSED_SEC - 0.1, nextState: 1, nextTime: 0.7 }), false);
    assert.equal(canOpen({ closedForSec: 9, nextState: 3, nextTime: 0.7 }), false);
    assert.equal(canOpen({ closedForSec: 9, nextState: 1, nextTime: 0.1 }), false);
  });
  t('wraps the queue index', () => {
    assert.equal(nextIndex(2, 3), 0);
    assert.equal(nextIndex(0, 3, -1), 2);
    assert.equal(nextIndex(0, 0), 0);
  });
  t('parses links and ids', () => {
    assert.equal(parseVideoId('https://www.youtube.com/watch?v=9IjI2y8OR70&t=5'), '9IjI2y8OR70');
    assert.equal(parseVideoId('https://youtu.be/DkFCrKTUTRI'), 'DkFCrKTUTRI');
    assert.equal(parseVideoId('dfpLn2gvW_E'), 'dfpLn2gvW_E');
    assert.equal(parseVideoId('not a link'), null);
  });
}
console.log(`${n} tests, 0 fail`);
