// AJN On Air Phase 3: Denver wall-clock helpers (DST-safe). Pure, no side effects.
const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short',
});
const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export interface DenverParts { year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number; dateKey: string }

export function denverParts(ms: number): DenverParts {
  const o: Record<string, string> = {};
  for (const p of fmt.formatToParts(new Date(ms))) o[p.type] = p.value;
  const year = Number(o.year), month = Number(o.month), day = Number(o.day);
  const p2 = (n: number) => String(n).padStart(2, '0');
  return { year, month, day, hour: Number(o.hour), minute: Number(o.minute), second: Number(o.second), weekday: WEEKDAYS[o.weekday], dateKey: `${year}-${p2(month)}-${p2(day)}` };
}

/** Epoch ms of a Denver wall-clock time on dateKey ("YYYY-MM-DD"). hour may be 24+ to mean the next calendar day. */
export function denverMs(dateKey: string, hour: number, minute = 0): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) throw new Error(`denverMs: bad dateKey ${dateKey}`);
  const want = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hour, minute);
  let guess = want + 7 * 3600_000;
  for (let i = 0; i < 3; i++) {
    const p = denverParts(guess);
    const have = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const diff = want - have;
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}

/** Denver weekday (0 = Sunday) of a calendar date. */
export function weekdayOfDateKey(dateKey: string): number {
  return denverParts(denverMs(dateKey, 12)).weekday;
}

export function hhmm(ms: number): string {
  const p = denverParts(ms);
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${p2(p.hour)}:${p2(p.minute)}:${p2(p.second)}`;
}
