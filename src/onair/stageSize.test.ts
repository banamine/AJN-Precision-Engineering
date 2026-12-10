import assert from 'node:assert/strict';
import { stageVirtualSize, isPortraitSize } from './stageSize';
assert.deepEqual(stageVirtualSize(1920, 1080), { w: 1920, h: 1080 });
assert.deepEqual(stageVirtualSize(0, 0), { w: 1920, h: 1080 });
assert.deepEqual(stageVirtualSize(832, 324), { w: 1387, h: 540 });      // short, wide window: design space halved (2x zoom cap) so text is readable
assert.deepEqual(stageVirtualSize(1000, 1000), { w: 1667, h: 1667 });
assert.deepEqual(stageVirtualSize(5000, 500), { w: 3333, h: 833 });    // clamped to 4:1
// u = min(w/1920, h/1080) in pixels: both axes of the virtual space map exactly onto the box
for (const [bw, bh] of [[832, 324], [1360, 436], [900, 900], [1920, 1080]]) {
  const v = stageVirtualSize(bw, bh), u = Math.min(bw / v.w, bh / v.h);
  assert.ok(Math.abs(v.w * u - bw) <= 1 || Math.abs(v.h * u - bh) <= 1, `${bw}x${bh}`);
}
assert.deepEqual(stageVirtualSize(1000, 1800), { w: 1080, h: 1944, portrait: true }); // big portrait box: no zoom
assert.deepEqual(stageVirtualSize(360, 600), { w: 600, h: 1000, portrait: true });    // 360 px phone: 1.8x zoom

assert.ok(isPortraitSize(stageVirtualSize(360, 600)));
assert.ok(!isPortraitSize(stageVirtualSize(900, 900)) && !isPortraitSize(stageVirtualSize(1920, 1080)));
for (const [bw, bh] of [[300, 530], [360, 640], [533, 400], [832, 324]]) { const v = stageVirtualSize(bw, bh), px = Math.min(bw / v.w, bh / v.h); assert.ok(px >= 0.5 - 1e-9, `${bw}x${bh} px/unit ${px}`); }
console.log('stageSize ok');
