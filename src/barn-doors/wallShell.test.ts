import assert from 'node:assert/strict';
import { wallFrameSrc } from './wallTemplate';
let n = 0; const t = (name: string, fn: () => void) => { fn(); n++; };
t('no video id gives an empty address', () => { assert.equal(wallFrameSrc('', false, 'https://a.b'), ''); assert.equal(wallFrameSrc(null, true, 'https://a.b'), ''); });
t('fs=0 is always on (full screen only through our button)', () => { assert.match(wallFrameSrc('abc', false, 'https://a.b'), /[?&]fs=0(&|$)/); assert.match(wallFrameSrc('abc', true, 'https://a.b'), /[?&]fs=0(&|$)/); });
t('kiosk adds controls=0 and disablekb', () => { const k = wallFrameSrc('abc', true, 'https://a.b'); assert.match(k, /controls=0/); assert.match(k, /disablekb=1/); assert.doesNotMatch(wallFrameSrc('abc', false, 'https://a.b'), /controls=0/); });
t('official nocookie embed with the origin encoded', () => { const s = wallFrameSrc('abc', false, 'https://a.b:3000'); assert.ok(s.startsWith('https://www.youtube-nocookie.com/embed/abc?enablejsapi=1')); assert.ok(s.endsWith('origin=https%3A%2F%2Fa.b%3A3000')); });
console.log(`${n} tests, 0 fail`);
