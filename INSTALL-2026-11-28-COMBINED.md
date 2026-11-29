# 2026-11-28 combined drop-in (everything from today in ONE zip)
Unzip over the app root, keeping paths. 19 files; nothing else to edit.

1. On Air portrait view (phone upright): src/onair/{OnAirPage.tsx,onair.css,stageSize.ts,stageSize.test.ts}
2. Music deck: src/components/ScheduleDeck.tsx
   - Music bank now loads the VA genre pools (All music + one per genre, deduped) and falls back to the plain channel list
     with a visible error line if they fail to load. DJ Lucas pools are appended after them (Halloween only in October, Denver).
3. DJ Lucas (@dj_lucas_80_album_): src/utils/djLucasPools.ts, src/data/djLucasAlbumsManifest.json, tools/build-dj-lucas-manifest.ts
4. One library-wide dedupe: src/utils/songKey.ts, tools/dedupe-report.ts, src/data/musicDedupe.json (GENERATED, 2,026 skipped tracks),
   tools/music-dedupe-overrides.json (YOUR 30 skip + 2 keep decisions; edit this, never the generated file), src/utils/musicGenrePools.ts
   Rebuild:  npx tsx tools/dedupe-report.ts review.csv - --overrides tools/music-dedupe-overrides.json --skip-out src/data/musicDedupe.json
   Group ids in the CSV are now stable (hash of the song), so they no longer change when the parser changes.
5. Title parser: src/utils/archiveMusicTitle.ts (DWs "Title (Artist) - Year", %XX, disc-track numbers, "#", numeric bands 883/112,
   tight hyphens, "(Snow)" -> "Snow")

Tests:  npx tsx src/onair/stageSize.test.ts && npx tsx test-music-dedupe.ts && npx tsx test-dj-lucas-pools.ts \
        && npx tsx test-dj-lucas-title.ts && npx tsx test-songkey.ts && npx tsx test-archive-music-title.ts && npx tsx test-music-genres.ts
Expected last line of test-music-dedupe: "music dedupe OK: 2026 skipped, 43147 pool tracks checked"
