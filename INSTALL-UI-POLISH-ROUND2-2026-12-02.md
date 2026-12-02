# AJN UI polish, Round 2 (2026-12-02) - drop-in

Drop the zip contents at the project root (paths start with src/). Wait for the sandbox build, then reload. If "issue while sharing your applet" shows right after the drop, do NOT click Fix the errors; wait for the build.

## Overwrites existing files (2, full files; no new files, no package.json, no configs)
- src/components/HomeView.tsx - Home "recently played" and "Favorites" rows no longer print the title twice: the grey second line is hidden when it is identical to the title (ignoring case/spaces). Rows with a different second line are unchanged.
- src/buildInfo.ts - label "Build 2026-12-02 - UI polish 2"

## Not touched
server.ts, src/MinimalPlayer.tsx, server/*, /api/archive/proxy, package.json, lockfiles, configs, and everything from Round 1.

## Base
The Builder export taken 2026-12-02 01:09 (package.json 127 scripts, Round 1 present).

## Check on the live app after publishing
Home -> Favorites and the recently-played list: each row shows the title once unless it has a different second line (e.g. "Euronews (France)" no longer repeats).
