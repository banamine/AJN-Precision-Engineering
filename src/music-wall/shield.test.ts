import assert from 'node:assert/strict';
import { readKiosk } from './kiosk';
let n = 0; const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name); };
t('off by default', () => { assert.equal(readKiosk('', ''), false); assert.equal(readKiosk('', '#music-wall'), false); });
t('?kiosk=1 before the #', () => assert.equal(readKiosk('?kiosk=1', '#music-wall'), true));
t('?kiosk=1 after the #', () => assert.equal(readKiosk('', '#music-wall?kiosk=1'), true));
t('other values are off', () => { assert.equal(readKiosk('?kiosk=0', ''), false); assert.equal(readKiosk('?kiosk=true', ''), false); assert.equal(readKiosk('?x=1&kiosk=1', ''), true); });
console.log(`${n} tests, 0 fail`);
