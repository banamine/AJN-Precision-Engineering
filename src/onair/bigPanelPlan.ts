/* Which content the large right-hand On Air panel shows on each 45 s turn. Pure: a function of the turn number and what is available.
 * With stories (the library "On this day" panel) every other turn is a story. The turns in between cycle through
 * lineup, weather, other-app panels, a board card, other-app panels, weather, so no kind is crowded out and each kind repeats at an even rhythm.
 * Each group walks its own list in order (weather: one city per appearance; other-app panels: the four areas in turn). */
export type PanelGroup = 'L' | 'W' | 'A' | 'B';
export const EXTRA_CYCLE: readonly PanelGroup[] = ['L', 'W', 'A', 'B', 'A', 'W'];

export interface BigPanelChoices {
  /** Story panel ("On this day") shown on the even turns; null when there are no stories (every turn is then an extra). */
  story: string | null;
  lineup: string | null;
  weather: string | null;
  /** Board cards (Digest, Station ID, Clock, Show card ...). */
  board: readonly string[];
  /** Other-app panels (Fresh on AJN, New in Podcasts, On the radio, Music library), only the ones with real data. */
  areas: readonly string[];
}

/** The panel for turn `step` (0, 1, 2 ...), or undefined when nothing at all is available. */
export function bigPanelAt(step: number, c: BigPanelChoices): string | undefined {
  let k = step;
  if (c.story !== null) { if (step % 2 === 0) return c.story; k = Math.floor(step / 2); }
  const lists: Record<PanelGroup, readonly string[]> = { L: c.lineup ? [c.lineup] : [], W: c.weather ? [c.weather] : [], A: c.areas, B: c.board };
  const cycle = EXTRA_CYCLE.filter((g) => lists[g].length > 0);
  if (!cycle.length) return c.story ?? undefined;
  const j = ((k % cycle.length) + cycle.length) % cycle.length;
  const g = cycle[j];
  const perRound = cycle.filter((x) => x === g).length;
  const before = cycle.slice(0, j).filter((x) => x === g).length;
  const list = lists[g];
  const n = Math.floor(k / cycle.length) * perRound + before;
  return list[((n % list.length) + list.length) % list.length];
}
