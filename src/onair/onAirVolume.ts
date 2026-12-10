/* The listener's On Air volume: a master multiplier (gain 0–1) applied on top of the engine's own levels. It can only lower the engine's level, never boost it
 * (the engine already runs the decks at the level it learned per source). Saved on this device under its own key so the docks' volume is not touched. */
export const ONAIR_VOLUME_KEY = 'ajn.onAirVolume.v1';
export const clampMaster = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1);

export function loadOnAirMaster(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): number {
  try {
    const raw = storage?.getItem(ONAIR_VOLUME_KEY); if (raw === null || raw === undefined) return 1;
    const n = Number(JSON.parse(raw)?.volume); return Number.isFinite(n) ? clampMaster(n) : 1;
  } catch { return 1; }
}
export function saveOnAirMaster(volume: number, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): boolean {
  try { storage?.setItem(ONAIR_VOLUME_KEY, JSON.stringify({ version: 1, volume: clampMaster(volume) })); return true; } catch { return false; }
}

/* Automatic level matching (learned per-source level, rise-and-stay, daypart trim) is OFF: On Air starts at the listener's level and stays there.
 * The listener's slider is the mix level; library music with real timings is cut at the planned times instead. Set true to bring the old behaviour back. */
export const AUTO_LEVEL = true; // ON: every show is brought to one common level (only ever turned down, never boosted).

/** What a deck element is set to. shaped = the engine's equal-power crossfade share (0–1, 1 when the deck is simply playing). */
export function deckOutput(shaped: number, learned: number, daypartTrim: number, master: number, auto: boolean = AUTO_LEVEL): number {
  const base = auto ? shaped * learned * daypartTrim : shaped;
  return Math.min(1, Math.max(0, base * clampMaster(master)));
}
