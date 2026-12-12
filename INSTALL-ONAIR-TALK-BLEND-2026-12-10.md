# On Air: short talk blend + even levels (2026-12-10)

Drop these 5 files over the same paths (replace):
- src/onair/runOfShow.ts       blend 15 s -> 3 s, no early bed (musicBedPct 0), music fade 10 s -> 3 s
- src/onair/engine.js          with bed 0, the next file stays paused until the last 3 s (its opening is no longer played silently)
- src/onair/onAirVolume.ts     AUTO_LEVEL = true (every show brought to one common level; only turned down, never boosted)
- src/onair/useOnAirPlayout.ts same level all day (no late-night trim); talk starts at its level instead of rising into it
- src/onair/onAirVolume.test.ts updated for auto level ON

Verified: all src/onair/*.test.ts pass, npm run build passes.
Undo the level change only: set AUTO_LEVEL back to false in src/onair/onAirVolume.ts.
