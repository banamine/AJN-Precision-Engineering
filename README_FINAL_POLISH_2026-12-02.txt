AJN final polish drop-in (base: 2026-12-02 2:41 AM Builder export; includes nothing from the CI test fix, Builder already has it).
1. public/images/ajn-app-icon.png: new app icon (tab icon, home-screen icon, link preview). Was a 404 on every page.
2. On Air: Digest panel now shows the 4 briefing stories plus up to 8 newest feed headlines (RSS feeds, Citizen Free Press), no repeats (newsMerge.ts buildDigestLines, useOnAirData.ts).
3. Slower switching: text items hold 8 s minimum (was 6) and 90 ms/char (was 70); big panel 40 s (was 30); side panels 60 s (was 45).
4. On Air music tracks without cover art show a music-note placeholder labelled AJN MUSIC instead of a letter tile (ShowArt.tsx bigIcon).
5. Music Wall: the "players: both ready" text is hidden when all is well (still shows while loading or on error).
6. Header: slightly less side padding between 1024 and 1600 px wide, so More no longer touches the right-hand chips at 1536 px.
Tests: tsc clean, vite build OK, newsMerge/PanelCarousel tests updated and passing, test:schedule chain passes.
