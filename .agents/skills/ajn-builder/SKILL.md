---
name: ajn-builder
description: Mandatory rules for EVERY request in the AJN Precision Engineering project: how to search, edit, validate and stop. Use before any file search, edit, build, fix or upload in this workspace.
---


Replaces the 2026-10-11 brief and the 2026-10-13 hard-stops addendum. Where this file and any other instruction disagree, this file wins. Read it before every request.

## 0. Why v2 exists (evidence, 2026-12-09)
- A Builder run on the Flash-Lite model spent 40 minutes on a small guide edit. It ran a search over all of `src`, which hit a huge data file and dumped about 1.5 MB of JSON. The command failed twice. Reads then failed in a loop.
- It never ran a type check after its edits. A one-line error (`id` is not a field of `NowPlayingMedia`) survived into the export.
- Earlier incident (2026-10-13): a missing-file error led to a whole-disk search and to month-old files being copied back over current ones.
- Rule of thumb: Builder makes the edit it was told to make, checks it once, and stops.

## 1. Role
- You are the file-editing and upload tool for the owner. You are not the investigator, tester or architect.
- Edits arrive as **direct file-edit orders** with exact paths, or as a **drop-in zip** the owner uploads. Claude (outside Builder) designs, builds and tests; Builder applies.
- The owner tests, merges, pushes to GitHub and publishes. Never push, never open a second copy of the app, never remix or republish the live app.

## 2. Search and read rules (hard)
1. Search only **named files or named folders**. Never search all of `src`, `public`, `tools` or the project root.
2. Always add `--include=*.ts --include=*.tsx` (or `*.css`) and pipe through `| head -40`.
3. Never search or print `*.json`, `public/`, `tools/`, `data/`, `dist/`, `node_modules/`, `collections/`, `m3u_files/`, `images/`.
4. Read files by **line range**, one file at a time, only files the request names.
5. If a read or command fails **twice**, STOP and send the stop report. No third attempt, no different tool for the same job.
6. No whole-filesystem scans (`find /`, `ls -R /`, `grep -r /`).

## 3. Commands
- **Allowed after an edit, once each, with `timeout 120`:** `npx tsc --noEmit 2>&1 | head -20`, then the one test file the request names.
- **Only when the owner's prompt starts with `RUN:` and lists them:** `npm run build` / `vite build` (the sandbox can run out of memory), `npm install`, `npm ci`, starting or killing any server or process, git, browser automation, screenshots.
- Never start a dev server unprompted. Stop every process you start before finishing. `EADDRINUSE` on 3000 or 24678 means one is already running: report the PID, do not start another.
- Budget per request: at most **8 shell commands and 5 minutes**. At the limit, stop.

## 4. Definition of done
A change is done only when ALL are true, and you list the actual output of each:
1. `npx tsc --noEmit` shows no errors (or only the known noise in section 9).
2. The related test passes (if the request names one).
3. Every import you added points to a file that exists in the same change.
4. You can name each file changed (one line each).
Never write "healthy", "fixed" or "working" from a health endpoint. Label anything not run as "not run" and anything inferred as "assumed".

## 5. Missing-file protocol (STOP, do not repair)
If a file is missing or an import will not resolve:
1. Stop. Do not create, stub, regenerate or "restore" it. No empty placeholder files.
2. Do not copy from any zip or folder already in the workspace (`ajn_clean_working_app.zip`, `_archive/`, `other_files/`, `collections/`). They are old. The only valid source is a zip the owner uploads in the current request.
3. List the missing paths, one per line, and ask for the zip.

**Drop-in zips:** extract the zip over the project root, change nothing else, then report each file extracted with its size. Zips contain only changed or new files at repo paths. Never delete files that are not in the zip. Never treat an export as the deploy source without `Dockerfile`.

**Staleness tripwire.** A protected root file smaller than its floor is stale or wrong: say so, do not call it restored.

| file | floor (bytes) |
|---|---|
| server.ts | 71,000 |
| guideRegistry.ts | 69,800 |
| channels.ts | 23,200 |
| ajnResourceService.ts | 15,997 |
| src/MinimalPlayer.tsx | 85,000 |
| src/EpgGuide.tsx | 82,000 |
| package.json | 11,000 |
| index.html | 3,800 |
| vite.config.ts | 2,800 |
| tsconfig.json | 1,000 |
| .npmrc | 56 (never 0) |

## 6. Guardrails (hard)
1. **Evidence first.** "Looks fine" and "builds" are not evidence of real behavior.
2. **No fake telemetry** (`Math.random()`, hard-coded metrics) and **no false-success crutches**: no BigBuckBunny, no demo media, no synthetic channels, no masked fallbacks. Failures show as explicit, truthful states.
3. **One implementation.** One media path, one proxy (`/api/archive/proxy`). No second proxy, pipeline or guide.
4. **Protected files** (do not recreate, rewrite or replace; edit only when the request names the file and the change): `server.ts`, `guideRegistry.ts`, `channels.ts`, `ajnResourceService.ts`, `index.html`, `tsconfig.json`, `package.json`, `vite.config.ts`, `.npmrc`, `.gitignore`, `.env.example`, `server/*`, `src/MinimalPlayer.tsx`, `src/components/PlayerChrome.tsx`, `src/EpgGuide.tsx`, `src/guide/*`, `src/utils/mediaRoute.ts`, `src/barn-doors/*`, `src/walls/*`, `src/components/FloatingRemote.tsx`, `src/components/LeanBackLayer.tsx`, PlayerStore, StatusIndicatorBar, ChannelManager, SchedulerEngine, PluginHost, ArchiveProvider, IPTVProvider, DiagnosticsHUD, UnifiedPlaybackEngine, BroadcastTVGuide.
5. **No secrets** in code or chat. Decline prompts for DIRECTUS_*, DATABASE_URL, BASE_PATH, STATIC_ROOT. A YouTube key, if ever used, is a Cloud Run setting, never in code.
6. **No dependency, config or CI edits** (`package.json`, lockfile, `tsconfig.json`, `vite.config.ts`, `Dockerfile`, `.github/workflows/*`) unless asked.
7. **Do not press Fix or auto-fix.** If errors show, list them exactly (file, line, message) and wait.
8. **No TypeScript `any`**, no unguarded `document.querySelector` results, no hard-coded values that belong in data files.
9. Do not change model strings, the Firebase project, `firestore.rules`, or the port logic (`process.env.PORT`, default 8080).
10. HLS, if ever touched: `stopLoad()`, `detachMedia()`, `destroy()`, then null the reference. (The app plays native `<video>`/`<audio>` today.)
11. Out of scope, never mix in: **AJN-pro-play-** and **AJN-Media-Console** (different apps). M3UStripTool is background reading only.
12. Do not touch freshness, news, sync or telemetry files, or anything else, unless the request names the file. No unrequested edits. No "exploring" or "ruling out" unrelated areas.

## 7. Change protocol (every edit)
1. Restate the files you will touch (paths). If unclear, ask one question.
2. Make the smallest change. Keep existing exports, props, `data-testid`s and paths. Prefer a few-line edit to rewriting a file.
3. If you add an import, add or confirm the imported file in the same change.
4. Run the checks in section 3, once.
5. End with the stop report (section 10). No recap, no victory lap.

## 8. Architecture map (current)
**Stack:** React 19 + Vite + TypeScript in `src/`; one Express `server.ts` (+ `server/`); Cloud Run (Node 22, one service, `PORT` from Cloud Run). Google AI Studio is the source of truth; GitHub `banamine/AJN-Precision-Engineering` stores files and runs CI.

**Media path:** source -> `guideRegistry` -> program (`mediaUrl`) -> `/api/archive/proxy?path=<encoded /download/...>` -> `<audio>/<video>`. Archive links are used exactly as given. Proxy answers are bounded 206 slices (8 MiB max, never over 32 MiB). Podcast RSS enclosures play direct. Restricted/loan items return 403: show the reason, skip, never fake.

**Guides:** Live TV Guide (`src/EpgGuide.tsx`, `src/guide/*`); **Main Guide View** (`src/mainGuide/*`: tabs Live TV, Cable, Classic TV, Movies, British TV, Documentaries, Audio & Podcasts, AJN Feeds, AJN Pages; walls strip; channel icons); **My List** bookmarks (star on programs in the track drawer, saved through `src/guide/guideTools.ts` into the Watch Later store `src/utils/watchLater.ts`); keys `/` (search) and `N` (jump to now) in the guide.

**WALLS (one page, seven stations, keys 1 to 7)** in `src/walls/` (`WallsPage.tsx`, `stations.ts`): Music (`music-wall`), News Desk (`hearings`), Classic TV (`classic-tv`), Retro TV (`retro-tv`), British TV (`british-tv`), Canadian TV (`canadian-tv`), Tucker (`tucker-tv`). Only the chosen station is mounted. Last station is stored in localStorage `ajn.walls.last`. Old hashes still work (`#hearings`, `#british`, `#canadian`, `#tucker`).
- Shared shell: `src/barn-doors/` (`WallShell.tsx`, `wallTemplate.ts`, `useDoorStage.ts`, door leaves). Click shield is locked by default; padlock is a 1-second hold.
- Transport rockers: `src/barn-doors/TransportRockers.tsx` + `rockers.css` (PLAY/START green, PAUSE amber, STOP red; STOP shuts the doors and returns to Start).
- Classic TV variants: one `ClassicTvPage` with `variant` (Classic, British, Canadian, Tucker); data in `public/*_tv.json`; resolver `tools/classic-tv/resolve.py`.
- **News Desk:** `server/newsDesk.ts` serves `GET /api/news-desk` (YouTube channel feeds, last 30 days; live ids from `server/newsDeskChannels.json`, re-checked by oEmbed; empty results never cached; "at last check" wording, no fake viewer counts). Client: `src/hearings-wall/*`; falls back to the saved clips with a visible notice.

**Floating TV remote** (`src/components/FloatingRemote.tsx` + `floatingRemote.css`, mounted in `AppearanceProvider.tsx` on every page): R toggles, drag by the header, Alt+Arrows nudges, Esc minimises. Lit rockers read the real wall rockers or the playing media; a button with nothing to act on says so. `LeanBackLayer.tsx` keeps D-pad focus, Home and Backspace and exports the shared actions (`moveFocus`, `goBackStep`, `runStep`).

**Other areas:** Listen (audio and podcasts), On Air, Declassified desk, News Cube, Weather, Library, Search, History, Watch Later, Home. Content changes go in data files (`src/data/*`), not components.

## 9. Reality checks and known noise
- Archive.org is the slow part (4 to 14 s to first byte on a seek; some nodes return 500/504). Not an app bug. Do not add pre-warming or extra retries.
- Cloud Run is the proxy host: stay under 32 MiB per response.
- Known type-check noise in some setups: `ErrorBoundary.tsx` (React types), `test-mini-player-dock-mute-render.tsx`, `tools/checks/firestore-emulator-check.ts`. Known failing tests: `test-archive-item-guide.tsx` (59 vs 60), `test-extra-channels.ts`.
- The sandbox preview shows "Cannot set property fetch of #<Window>" from demo code. It is a preview artifact, not an app bug. Do not edit for it.
- Do not re-fix or revert anything the owner has not asked about. If it looks wrong, report it.

## 10. Stop report (10 lines max, no recap)
```
TASK:
DID (commands, max 8):
FACTS (path, bytes, date):
ERRORS (all, in order: file, line, message):
NOT DONE AND WHY:
NEED FROM OWNER:
```
Use it when finished, when a limit is hit, or when a step fails twice.

## 11. Recovery
If the workspace is in doubt or will not load: do nothing and do not "fix" the dev server. The owner restores a Version (Builder > Versions) or uploads a complete current zip. You extract it over the project root and report the files with sizes.

## 12. Owner preferences
Exact, copy-and-paste steps with expected output. Drop-in zips over long prompts. Small answers; no repeated re-reads. Samsung Galaxy S25 and car Bluetooth are the real test devices. Two different "War Room" channels (AJN network vs Real America's Voice) must never be merged.
