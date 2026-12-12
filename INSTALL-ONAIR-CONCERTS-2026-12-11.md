# On Air: concerts in the evening and overnight + station IDs off (2026-12-11)
Unzip over the project root (Builder: upload, extract, change nothing else). This zip includes the station-ID-off change, so you do not need the earlier "StationIDs_Off" zip.

Concerts
- A concert is ONE unit: every track in order, played whole. Never cut, never placed before 18:00 or after 05:00 Denver.
- server/onairFiller.ts + server.ts: /api/onair/filler now has a "concerts" group (40 whole concerts a day, from the concert library; only concerts whose every track has a known length, 30 to 150 minutes).
- src/onair/dayPlanner.ts: in evening and overnight gaps the planner may place a concert, chosen by length (same idea as old-time radio), never two concerts in a row. pickOtr and chooseCut are unchanged.
- src/onair/plannerAdapter.ts: concerts rotate by date like the old-time radio pools (no repeat until the pool is used up) and become one music block with all tracks.
- If the Library is marked down, the player's existing safety swaps that block for the Live 109 backup station.

Station IDs off (from the earlier zip) + a fix
- STATION_IDS_ENABLED = false, no station-ID entries in src/data/stationIds.json.
- Fix: the planner no longer reserves 10 seconds for each ID that is never played. Without this the day ran about 5 minutes short and Rush slots could start early.
- src/onair/dayRollover.test.ts now uses the end of any spoken clip as the "break" (it used station IDs before).

Tests: npx tsx --test src/onair/concerts.test.ts src/onair/plannerAdapter.test.ts src/onair/dayPlanner.test.ts src/onair/dayRollover.test.ts src/onair/stationIdLimit.test.ts
