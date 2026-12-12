# On Air: radio show pictures + 6-second station ID (2026-12-10)
Unzip over the project root (Builder: upload, extract, change nothing else).

1. CBS Radio Mystery Theater picture: new public/ajn-art/onair-cbs-mystery-theater.jpg, changed src/onair/fillerArt.ts. (Rush, The Quash and Long John Nebel pictures were already in the app and match your photos.)
2. Station ID is 6 seconds, no more (normal speed, short fade at the end):
   - New public/audio/station-ids/ajn-id-6s.mp3 (5.85 s, the whole "tail" line, not sped up). Not heard by Claude after the fade, listen to it.
   - src/data/stationIds.json lists only this ID for the planner (the long 7.5 s and 20 s cuts and the old tail entry are gone from the list). src/onair/plannerAdapter.ts: only IDs of 6 s or less may play, every ID is stopped at 6 s, never two IDs in a row, never more than one a minute. If no ID of 6 s or less exists, no station ID plays at all.
Tests: npx tsx --test src/onair/stationIdLimit.test.ts src/onair/plannerAdapter.test.ts src/onair/fillerArt.test.ts
