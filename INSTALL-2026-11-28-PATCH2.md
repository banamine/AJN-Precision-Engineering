# Patch 2 (on top of the combined 2026-11-28 zip) - 6 files, unzip over the app root
- src/components/MiniPlayerDock.tsx + src/index.css + src/App.tsx: the floating mini player now sits at the BOTTOM (just above the phone's bottom bar),
  is smaller (36px controls, tighter padding, 380px wide on desktop), and its PLAYING chip is hidden on phones (it was overlapping the time).
  It no longer covers page titles at the top.
- src/utils/djLucasPools.ts: DJ Lucas songs now show "Artist - Title" (was "10. Sleeping Child (...)" with the track number).
- src/hooks/useScheduleController.ts: ONE added console.warn when the schedule skips its own next-track hand-off. If a song ends and the app
  jumps to a library video again, open the browser console (F12) and send me any line starting with "[AJN schedule] hand-off skipped".
- test-dj-lucas-pools.ts: also checks the titles.
