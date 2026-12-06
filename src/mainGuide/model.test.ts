// Run: npx tsx src/mainGuide/model.test.ts
import assert from 'node:assert/strict';
import type { Program, ScheduleChannel } from '../types';
import { cellLabel, formatRange, buildRows, canScrubLater, cellAt, followStartMin, formatClock, maxEndMin, mergeSameTitle, parseChannelName, scrubStart, showsEndCap, visibleCells } from './model';

const prog = (id: string, title: string, s: number, e: number, extra: Partial<Program> = {}): Program => ({
  id, guideId: 'cable-tv', channelId: 'c', title, startTime: s, endTime: e, startHour: s, endHour: e, mediaType: 'video', mediaUrl: `https://x/${id}.mp4`, ...extra,
});
const ch = (id: string, name: string, programs: Program[]): ScheduleChannel => ({ id, guideId: 'cable-tv', name, mediaType: 'video', programs });

// name parsing: tags become flags, nothing invented
const p = parseChannelName('Sample Anime (1080p) [Geo-blocked] [Not 24/7]');
assert.equal(p.clean, 'Sample Anime'); assert.equal(p.quality, '1080p'); assert.equal(p.geoBlocked, true); assert.equal(p.not247, true);
assert.equal(parseChannelName('Plain Channel').geoBlocked, false);

// clock + window
assert.equal(formatClock(490), '8:10 AM'); assert.equal(formatClock(0), '12:00 AM'); assert.equal(formatClock(1439), '11:59 PM');
assert.equal(followStartMin(490), 450);            // 8:10 -> 7:30
assert.equal(followStartMin(5), 0);                // clamped at midnight
assert.equal(followStartMin(1430), 1200);          // clamped so a 4h window fits the day

// merge: same title back to back only
const cells = [prog('a', 'Show', 8, 8.5), prog('b', 'Show', 8.5, 9), prog('c', 'Show', 10, 10.5)].map((x) => ({ program: x, slots: [x], title: x.title, startMin: x.startHour! * 60, endMin: x.endHour! * 60 }));
const merged = mergeSameTitle(cells);
assert.equal(merged.length, 2); assert.equal(merged[0].slots.length, 2); assert.equal(merged[0].endMin, 540);

// rows: AJN LOOP for cable-tv, end-cap from the real last program, none for midnight-reaching rows
const rows = buildRows('cable-tv', [ch('w', 'Westerns', [prog('1', 'A', 7, 8), prog('2', 'B', 8, 9.75)]), ch('n', 'News Loop', [prog('3', 'N', 6, 24)])], Date.UTC(2026, 11, 6, 15, 0));
assert.equal(rows[0].kind, 'AJN LOOP'); assert.equal(rows[0].endMin, 585);
assert.equal(showsEndCap(rows[0], 450), true); assert.equal(showsEndCap(rows[0], 0), false); assert.equal(showsEndCap(rows[1], 450), false);
assert.equal(cellAt(rows[0], 490)?.title, 'B'); assert.equal(cellAt(rows[0], 700), null);
assert.equal(visibleCells(rows[0], 450).length, 2);

// scrub is bounded by the real schedule end
assert.equal(maxEndMin(rows), 1440);
assert.equal(scrubStart(450, 60, 585), 510);       // can move one hour
assert.equal(scrubStart(510, 60, 585), 525);       // clamped: last window still contains the real end
assert.equal(canScrubLater(450, 585), true);
assert.equal(canScrubLater(525, 585), false);      // '>' disables at the end
assert.equal(scrubStart(10, -60, 585), 0);

// live-tv: single all-day block = LIVE banner (no times); several timed programs = GUIDE
const live = buildRows('live-tv', [
  ch('l1', 'Cartoons (720p)', [prog('x', 'Cartoons', 0, 24)]),
  ch('l2', 'Movies', [prog('y', 'M1', 8, 10), prog('z', 'M2', 10, 12)]),
], Date.UTC(2026, 11, 6, 15, 0));
assert.equal(live[0].kind, 'LIVE'); assert.equal(live[0].endMin, null); assert.equal(live[1].kind, 'GUIDE');
assert.equal(formatRange(0, 1440), 'All day'); assert.equal(formatRange(480, 570), '8:00 AM – 9:30 AM');
const eq = mergeSameTitle([prog('e1', 'Ep', 8, 8.5), prog('e2', 'Ep', 8.5, 9)].map((x) => ({ program: x, slots: [x], title: x.title, startMin: x.startHour! * 60, endMin: x.endHour! * 60 })));
assert.equal(cellLabel(eq[0]), 'Ep (2 x 30 min)');
const uneq = mergeSameTitle([prog('u1', 'Ep', 8, 10), prog('u2', 'Ep', 10, 11)].map((x) => ({ program: x, slots: [x], title: x.title, startMin: x.startHour! * 60, endMin: x.endHour! * 60 })));
assert.equal(cellLabel(uneq[0]), 'Ep (2 slots)');
console.log('mainGuide model: all checks passed');
