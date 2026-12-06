# Main Guide View, phase 2 drop-in (2026-12-06)

Built on your export `ajn-precision-engineering-dec-6-2026-9-12-51-am.zip`. Drop into Google AI Studio at the same paths.

## Files
Overwritten (3): `src/App.tsx`, `src/mainGuide/MainGuidePage.tsx`, `src/mainGuide/mainGuide.css`
New (2): `src/mainGuide/returnFlag.ts`, `src/mainGuide/MainGuideReturn.tsx`
No package.json, config or lockfile changes.

## What changed
1. **Start channel selector.** Jump to channel now has a star next to each channel. Star one and the guide opens on that tab and scrolls to that channel next time. "Go there" and "Clear" sit at the bottom of the popover. Saved in this browser only (`ajn.mainGuide.start.v1`).
2. **Movable miniplayer.** Drag the bar at the top of the box, or focus it and use the arrow keys (Shift = bigger step), or press the corner button to hop to the next corner. Position is remembered per phone/desktop. The open box on a phone stays a bottom sheet (not draggable); the minimized pill is draggable.
3. **Inline video + expand/return.** Tuning a channel now stays on the guide and the picture plays inside the miniplayer. It is the same single app player, re-styled in place (App.tsx keeps `#persistent-player` mounted, no second video). Expand (or F) opens the full player; a "Main Guide View" button on the player page brings you back. Audio-only items show their title in the box.
   Tuning also reopens the box if it was minimized or closed.

## App.tsx edits (4 small ones)
- import `MainGuideReturn`
- `handleMainGuideSelect` (stay-on-page tune) passed to MainGuidePage
- `#persistent-player` is no longer hidden on `main-guide`; it is parked offscreen by an inline style and laid over the box only while the box is open
- `<MainGuideReturn />` rendered once next to `SyncedVideoPip`

## Test (about 2 minutes)
1. Open Main Guide View, tap a program: video plays inside the box, you stay on the guide.
2. Drag the top bar of the box; reload the page; it should come back where you left it.
3. Jump to channel, star a channel, reload: the guide opens scrolled to it.
4. Expand: full player opens with a "Main Guide View" button; tap it to return and the video keeps playing.
5. Minimize the box: sound continues, picture hides. Restore: picture returns.

## Verified here / not verified
Verified in a stubbed browser harness (Chromium): video box aligns exactly with the frame, drag + saved position, corner hop, keyboard move, pin saved and scrolled to after reload, Expand navigation, no console errors, `npx tsx src/mainGuide/model.test.ts` passes, tsc clean for these files.
Not verified: real streams in the real PlayerView (the harness uses a stand-in player). If a real stream shows chrome inside the box, tell me what you see.
