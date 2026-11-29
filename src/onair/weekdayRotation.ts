// AJN On Air Phase 3: which specialty show fills the evening on each weekday (Denver). Edit WEEKDAY_SPECIALTY to change it.
// Sunday is The Quash plus extended music: the planner fills any evening time the shows do not use with music.
export type SpecialtyKey = 'coast-to-coast' | 'alex-jones-archive' | 'long-john-nebel' | 'nwo-1969' | 'the-quash';

/** 0 = Sunday ... 6 = Saturday. */
export const WEEKDAY_SPECIALTY: Record<number, SpecialtyKey> = {
  0: 'the-quash',
  1: 'coast-to-coast',
  2: 'alex-jones-archive',
  3: 'long-john-nebel',
  4: 'coast-to-coast',
  5: 'alex-jones-archive',
  6: 'nwo-1969',
};

export const SPECIALTY_NAMES: Record<SpecialtyKey, string> = {
  'coast-to-coast': 'Coast to Coast',
  'alex-jones-archive': 'Alex Jones archive',
  'long-john-nebel': 'Long John Nebel',
  'nwo-1969': 'New World Order Exposed (1969)',
  'the-quash': 'The Quash',
};

export function specialtyFor(weekday: number): SpecialtyKey {
  const k = WEEKDAY_SPECIALTY[weekday];
  if (!k) throw new Error(`specialtyFor: weekday ${weekday} not 0-6`);
  return k;
}
