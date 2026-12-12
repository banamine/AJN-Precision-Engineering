# On Air: fix the broken planner calls + CBS Radio Mystery Theater descriptions (2026-12-12, replaces both earlier drop-ins)

Built on main at fdbe9bc ("never-silent gap guard"), the same code as your Dec 12 3:43 AM export. Copy each file to the same path in the project, replacing the old copy where one exists.

| Path | New or changed |
|---|---|
| src/onair/OnAirPage.tsx | FIX: planner calls back to the working form (filler pool, act.segments); no musicLibrary import. Plus the CBSRMT stage chips, synopsis and Show card lines. Gap-guard changes kept. |
| src/onair/useOnAirPlayout.ts | FIX: Machine type declares fadeStartMs (already used by the engine) |
| src/rumble/logic.test.ts | FIX: expects /api/news-desk (Rumble regression test) |
| public/data/cbsrmt-episodes.json | new: 1,399 episode details, keyed by Archive file name |
| src/onair/otrEpisodeInfo.ts | new: lookup module and React hook |
| src/onair/otrEpisodeInfo.test.ts | new: test |
| tools/metadata/build_cbsrmt_episodes.py | new: rebuilds the JSON from the research catalog |
| src/onair/onair.css | changed: fdbe9bc's version plus 6 lines at the end |
| package.json | changed: the new test is added to `test:schedule` |

Checks on this code: `npx tsc --noEmit` passes (0 errors, was 7), On-Air tests pass, `npm run build` passes.

To check: start On Air. The day planner should build normally. When a CBS Radio Mystery Theater episode plays, the stage shows "Episode #…", "Aired …", a genre chip and the synopsis.
