# Canadian Cinema guide (2026-12-09), built on the 4:45 AM export
New guide "Canadian" in Select Guide (original TV Guide) and in Main Guide View's tab row, with 9 Canadian channels, 143 films:
Drama & Romance 32, Comedy & Satire 16, Crime/Thriller/Noir 22, History & Prestige 16, Indigenous Cinema 4, Sci-Fi/Horror/Cult 14, Family & Adventure 13, Mounties & Northern Matinees 15, Docs & Shorts 11.
Every file, runtime and thumbnail comes from real Archive.org metadata (tools/build_canadian_manifest.py, run 2026-12-10). Nothing is invented. Codecs were not probed.
Files
- NEW: src/data/canadianTvManifest.json, server/canadianTv.ts, test-canadian-cinema.ts, tools/build_canadian_manifest.py, tools/canadianCatalog99.json, tools/canadian_report.txt
- CHANGED (small): guideRegistry.ts (guide entry + schedule branch), server.ts (export list, test hook), server/library.ts (library category), package.json (test script), TvGuideView.tsx, prefs.ts, MainGuidePage.tsx, WallsStrip.tsx, walls.test.ts
- If Builder already changed the 5 UI files, use CANADIAN_EDITS.txt instead of replacing them.
Verify: npx tsx test-canadian-cinema.ts -> "canadian-cinema OK" with 9 channels; npx tsx src/mainGuide/walls.test.ts -> "walls tests OK".
Live: open TV Guide, "Canadian" button appears after British TV; open a channel and play a film (large files stream through the bounded range proxy: first start may take a few seconds).
Left out on purpose: Rock & Rule (only a HiRes .mpeg4 file, not browser-safe), "Breathtaking Canada" (identifier truncated in the list, search found nothing).
