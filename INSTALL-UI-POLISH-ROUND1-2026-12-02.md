# AJN UI polish, Round 1 (2026-12-02) - drop-in

Drop the zip contents into Google Builder at the project root (paths start with `src/`). Wait for the sandbox build to finish, then reload. If you see "issue while sharing your applet" right after the drop, do NOT click Fix the errors; wait for the build.

## Overwrites existing files (8, all full files; no new files, no package.json, no configs)
- src/App.tsx - sets --ajn-bottom-h so the mini player sits above the mobile bottom nav
- src/index.css - phones-only (<768px) larger tap areas, appended at the end
- src/EpgGuide.tsx - 23 tiny-text classes become 12px on phones only (text-xs md:text-[Npx])
- src/components/RadioBriefingPlayerOverlay.tsx - same, 4 tokens
- src/components/Navigation.tsx - 3 dropdown menus now opaque
- src/components/LibraryView.tsx - disabled category pills 40% -> 60% opacity
- src/hooks/useCloudSync.ts - 2 console.debug lines ONLY (investigation, no behavior change)
- src/buildInfo.ts - label "Build 2026-12-02 - UI polish 1" (shows in the More menus)

## Not touched
server.ts, src/MinimalPlayer.tsx, server/*, /api/archive/proxy, package.json, lockfiles, configs.

## Base
Built on the local B:\...\repo files synced 2026-12-01 13:21 UTC. The newest Builder export in N:\New Downloads could NOT be compared (folder access was denied). If you edited any of these 8 files in Builder after your last export, tell Claude before dropping.

## Check at 390px wide (phone) and desktop
1. Play anything: mini player sits fully above the bottom nav (>= 56px from the bottom).
2. Library category pills, TV Guide toolbar (Grid / Roster / Channel / Yesterday / Today / Tomorrow), a few EPG rows: no bad wrapping; labels 12px.
3. Pills/buttons with overflow-hidden or their own after: effect may not get the bigger tap area (known limit).
4. More / My Library menus: no text showing through.
5. Desktop >= 768px: looks the same as before except opaque menus.
6. Console: filter `[ajn-sync]`; send Claude the number of `attach` and `runSync` lines per load.
