import assert from 'node:assert/strict';
import { getScheduleForGuide, getGuideById } from './guideRegistry';
import { notWebPlayableVideo, unplayableReason } from './server/sources/archiveLinks';
import manifest from './src/data/canadianTvManifest.json';

assert.equal(getGuideById('canadian-cinema')?.name, 'Canadian Cinema');
const day1 = await getScheduleForGuide('canadian-cinema', new Date('2026-12-10T12:00:00Z'));
const day2 = await getScheduleForGuide('canadian-cinema', new Date('2026-12-11T12:00:00Z'));
assert.ok(day1.length >= 8, 'Canadian guide has its channels');
const ids = new Set<string>();
for (const ch of day1) {
  assert.ok(ch.programs.length > 0, `${ch.name} has programmes`);
  assert.equal(ch.guideId, 'canadian-cinema');
  assert.equal(ch.programs[0].startHour, 0);
  assert.ok(Math.abs(ch.programs[ch.programs.length - 1].endHour! - 24) < 1e-6, `${ch.name} fills the day`);
  for (const p of ch.programs) {
    assert.equal(notWebPlayableVideo(p.archivePath), null, `${p.archivePath} is web-playable`);
    assert.equal(unplayableReason(p.archivePath), null);
    assert.ok(!ids.has(p.id), `unique id ${p.id}`); ids.add(p.id);
    assert.ok(p.guideId === 'canadian-cinema' && p.mediaType === 'video');
  }
}
assert.equal(manifest.items.length, manifest.itemCount);
assert.ok(manifest.items.every((i: any) => i.durationSeconds > 0 && /\.(mp4|m4v)$/i.test(i.file)), 'only real mp4 files with real runtimes');
assert.notEqual(day1.map((c) => c.programs.map((p) => p.title).join('|')).join('#'), day2.map((c) => c.programs.map((p) => p.title).join('|')).join('#'), 'rotation moves next day');
console.log('canadian-cinema OK', day1.map((c) => `${c.name}:${manifest.items.filter((i: any) => i.channelId === c.id).length}`).join(', '));
