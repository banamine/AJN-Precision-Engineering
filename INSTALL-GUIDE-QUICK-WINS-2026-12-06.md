# Guide quick wins (2026-12-06), built on your 10:16 export
New (1): src/mainGuide/prefs.ts
Overwritten (4): src/mainGuide/MainGuidePage.tsx, src/mainGuide/mainGuide.css, src/mainGuide/MiniGuide.tsx, src/components/HomeView.tsx. No App.tsx, package or config changes.

1. Favorites: star on each channel (desktop channel column, the details drawer, and the mini guide). Favorites sort first, and a "★ Favorites" pill filters to them. Saved in this browser.
2. Mini guide: the channel that is playing gets an amber edge, a "Playing" tag and a "Next ⏭" button that plays the next program from its start.
3. Resume: Main Guide View reopens on the last tab and group you used (a pinned start channel still wins). A remembered group that no longer exists falls back to All.
4. Channel stepping: [ and ] play the previous / next channel in the list being shown (wraps around); "‹ Ch" / "Ch ›" buttons in the miniplayer do the same for touch. Added to the ? shortcuts list.
Test: star two channels and reload; press ] on the guide; play a channel and look at the Discover mini guide.
Verified in a stub harness (favorites order + pill, resume, stepping, mini highlight, no console errors, tsc clean). Real streams and real styling not seen.
