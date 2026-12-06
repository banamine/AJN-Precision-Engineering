# Main Guide View, drop-in (2026-12-06)

A NEW lazy-loaded page. The existing TV Guide (EpgGuide, TvGuideView, BroadcastTVGuide) is not touched.
Based on export `ajn-precision-engineering-dec-6-2026-7-11-30-am.zip` (7:34 AM, 127 scripts).

## New files (4)
- src/mainGuide/MainGuidePage.tsx
- src/mainGuide/model.ts
- src/mainGuide/model.test.ts
- src/mainGuide/mainGuide.css

## Overwritten files (4, one small edit each; everything else in them is unchanged)
- src/types.ts: Destination gains 'main-guide'
- src/nav/lastView.ts: "main-guide" added to VALID_DESTINATIONS
- src/App.tsx: lazy import, alias (#main-guide), wide-page class lists, render block
- src/components/Navigation.tsx: "MAIN GUIDE VIEW" entry in the More menu (mobile More sheet and the Vault list)

No package.json, lockfile or config files are in this drop.

## Test it
1. Wait for the sandbox build, reload. Open More, MAIN GUIDE VIEW (or go to #main-guide).
2. Tabs: Live TV, Cable TV, Classic TV, AJN Pages. Group pills filter by the channel's own group.
3. Live TV rows with one all-day block show a LIVE banner (no times). Cable and Classic rows say "AJN schedule".
4. Click a program: it plays through the normal player (same as every guide). Come back: the player box shows what is playing.
5. Keys while focus is on the page: arrows, Enter, I, comma and period (scrub), N, J, M, F, ?, Esc.
6. Run: `npx tsx src/mainGuide/model.test.ts` expects "mainGuide model: all checks passed".

## Build notes (adapted from the mock-up to the real app)
- Data is the real /api/schedule through the shared loader. No sample data.
- Times follow the existing guide convention (hours of the viewer's local day). The schedule feed is one day, so the scrub range is that day. The agreed 48-hour Classic TV cap is not reachable until the feed carries more than one day.
- The player box is a shell over the app's one player. It does not play video itself, and tuning opens the player page like every other guide. In-page video is a later phase.
- Geo-blocked channels show a badge only. They are never hidden.
- Not included yet: [ and ] channel keys (need the in-page player), Home/Discover/Quick Start links, filter by genre pills (groups are used instead).
