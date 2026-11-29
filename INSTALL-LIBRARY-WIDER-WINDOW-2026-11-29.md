# Library "On This Day" — wider window, build 1 (2026-11-29)

Drop into Google AI Studio at project-root paths. No package.json or config files are included.

## Overwrites existing files (7)
- src/desk/onThisDay.ts        tiers (today / within 7 days / this month / rest), seeded rotation, category dealing, cycle cap, "This month in YEAR" label
- src/onair/OnAirPage.tsx      uses the tiers + a Denver day/3-hour seed (7 changed lines)
- src/onair/ArchiveOnThisDay.tsx   library items now also run in the big panel (de-duplicated against Desk stories); Rush stays in the small panel only
- server/desk.ts               6 new Desk categories: NASA, Joint Chiefs, Defense Dept., NSA, Nazi war crimes, OSS (FBI still off)
- server/deskSnapshot.ts       snapshot cap 300 -> 600
- src/desk/stories.test.ts, src/onair/archiveEntries.test.ts   updated/extended tests (already in `npm run test:schedule`)

## New files (1)
- INSTALL-LIBRARY-WIDER-WINDOW-2026-11-29.md (this note)

## Verified here
tsx tests pass: stories, archiveEntries, server/desk, server/deskSnapshot, storyReadable. The two .tsx files compile (syntax). NOT run: full tsc typecheck, the live app, Archive.org (sandbox has no access).

## What you will see after the drop
- Stories dated today first, then within 7 days (nearest first), then this month, then the rest, never more than 36 stories per pass.
- The "rest" order changes every day and every 3 hours, and categories alternate (no run of the same category).
- Library items appear between stories in the big panel. Labels: "On this day / This week / This month / From YEAR".
- The extra categories only add cards after the weekly Desk snapshot job runs again (Actions > ajn-desk-snapshot > Run workflow; set per_beat to 60 for more). Until then the panel uses the existing cards, just ranked better.

## Check after the drop
1. Reload On Air; the counter in the panel should be larger than before only if the Desk has more than 13 readable stories (see the live /api/desk).
2. Reload after 3 hours or on another day: the order of the later stories differs.
3. Next snapshot: package.json still 127 scripts.

## Not in this build (next)
Server window for library items (+-7 days / month, about 48), the pre-built 366-day calendar, per-browser "seen" memory, category colours.
