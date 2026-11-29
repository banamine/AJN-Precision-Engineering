# AJN On Air Phase 2: break builder and song packer (pure code, no UI)
Files (extract so they land at these paths; there is NO wrapper folder):
- src/onair/musicPicker.ts       song packing + guards (3 h cooldown, artist-8, genre-2, explicit 22:00-05:00, overnight-only, Paul Harvey fallback)
- src/onair/breakPlanner.ts      planBreakPoints() and buildPodcastSegments()
- src/onair/alexJonesClock.ts    the :29 / :57:50 clock for Alex Jones shows only
- src/onair/breakPlanner.test.ts gate tests (12 / 35 / 60 / 180 min) plus guard tests
- package.json                   adds "test:breaks" and runs it at the end of "test" (based on the 03:28 snapshot; nothing else changed)
Nothing imports these yet. Run: npm run test:breaks   (expect: "breakPlanner.test.ts: all checks passed")
