# Main Guide View: all 8 guides, icon fallback, Walls strip (2026-12-09)
Drop these files at the same paths (built on the 4:45 AM export). No server, package or other file changes.
- src/mainGuide/MainGuidePage.tsx, MiniGuide.tsx, prefs.ts, mainGuide.css (replaced)
- src/mainGuide/ChannelIcon.tsx, WallsStrip.tsx, walls.test.ts (new)
What changed
1. Guide tabs now match the original TV Guide: Live, Cable, Classic, Movies, British TV, Documentaries, Audio & Podcasts, AJN Feeds, AJN Pages. The tab row scrolls sideways. Audio & Podcasts loads only when clicked (light first, same as the original).
2. Channel icons: logo, then AJN show art (Alex / War Room only), then the channel's own program thumbnail, then a small glyph, then initials. A picture that fails to load drops to the next one.
3. Walls strip (7 chips) under the guide and under the Discover mini guide; each chip opens that station on the Walls page. Tap a program: British TV and Classic TV channels (and Retro/Canadian-named ones) get a "Watch on wall" button in the details panel.
Verify: npx tsx src/mainGuide/walls.test.ts -> "walls tests OK"; open Main Guide View, scroll the tabs, tap Documentaries, tap a wall chip.
