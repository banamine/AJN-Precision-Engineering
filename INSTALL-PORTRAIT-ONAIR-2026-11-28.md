# On Air: phone-upright (portrait) layout, 2026-11-28
Replace these 4 files (same paths), then Publish:
- src/onair/stageSize.ts
- src/onair/stageSize.test.ts
- src/onair/OnAirPage.tsx
- src/onair/onair.css
Only boxes narrower than 0.85:1 (phone upright) change. Landscape/desktop use the old code path.
Test: open On Air on the phone upright, then sideways; sideways must look exactly as before.
