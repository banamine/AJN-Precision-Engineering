# Discover page: mini guide + slim radio (2026-12-06), built on your 9:45 export
New (1): `src/mainGuide/MiniGuide.tsx`
Overwritten (2): `src/components/HomeView.tsx`, `src/components/LiveRadioBand.tsx`. No App.tsx, package or config changes.

Layout: the right column beside the hero is now Live Now (unchanged) -> slim Live Radio row -> Mini guide. The full-width Live Radio band below the hero is gone (same radio button, same behaviour, same real station count). Below xl screens the column simply stacks under the hero.

Mini guide: Live / Cable / Classic tabs, find-channel box, each channel shows what is on now, a progress bar, time left and Next. Click a row to play it (same tune-in rule as the Main Guide View). Expand opens Main Guide View. The up-arrow closes it to a one-line "Guide / Show guide" bar, remembered in this browser. Quick menu chips at the bottom: Shows, Listen, Vault, On Air, Classic TV, News. If a guide fails to load it says so with Try again; no fake rows.

Test: open Discover, check the red-box area is filled, click a row, Expand, Close then reload (stays closed), click Open on the radio row (radio panel opens).
Verified in a stub harness (tabs, play, expand, shortcuts, filter, close + persistence, no console errors, tsc clean). Not seen: final styling in the real app (the harness has no Tailwind), so send a screenshot for spacing tweaks.
