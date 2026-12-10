// Big On Air panel: fixed weighted slot table (independent of the small Slot A panel).
// 20 slots x 90 s = a 30-minute cycle. Pure and clock-driven, so every viewer sees the same panel.

export type SlotKind = 'substack' | 'library' | 'digest' | 'lineup' | 'weather';

export const SLOT_MS = 90_000;
export const CYCLE_SLOTS = 20;
export const CYCLE_MS = SLOT_MS * CYCLE_SLOTS;

/** Build 2 weights (Substack live). Build 1 runs with Substack unavailable and rescales to 9/6/3/2. */
export const BASE_WEIGHTS: Record<SlotKind, number> = { substack: 7, library: 6, digest: 4, lineup: 2, weather: 1 };

export type Availability = Record<SlotKind, boolean>;
/** Number of reel pictures available to the two picture kinds. Frozen per 30-minute lap by the page so the table stays stable within a lap. */
export type PoolSizes = Partial<Record<'substack' | 'digest', number>>;
/** A picture may be shown about this many times per 30-minute lap before its kind gives slots back to the others. */
export const MAX_VIEWS_PER_PICTURE = 2;
const SLIDES_PER_SLOT = SLOT_MS / 9_000;
export const slotCap = (pool: number): number => Math.max(1, Math.floor((pool * MAX_VIEWS_PER_PICTURE) / SLIDES_PER_SLOT));

/** Largest-remainder scaling of the available kinds' weights to exactly CYCLE_SLOTS. Order of kinds is fixed. */
export function weightsFor(avail: Availability, pools: PoolSizes = {}): Record<SlotKind, number> {
  const kinds = (Object.keys(BASE_WEIGHTS) as SlotKind[]).filter((k) => avail[k]);
  const out: Record<SlotKind, number> = { substack: 0, library: 0, digest: 0, lineup: 0, weather: 0 };
  if (!kinds.length) return out;
  const total = kinds.reduce((s, k) => s + BASE_WEIGHTS[k], 0);
  const exact = kinds.map((k) => ({ k, v: (BASE_WEIGHTS[k] * CYCLE_SLOTS) / total }));
  let used = 0;
  for (const e of exact) { out[e.k] = Math.floor(e.v); used += out[e.k]; }
  const byRemainder = exact.slice().sort((a, b) => (b.v - Math.floor(b.v)) - (a.v - Math.floor(a.v)) || BASE_WEIGHTS[b.k] - BASE_WEIGHTS[a.k]);
  for (let i = 0; used < CYCLE_SLOTS; i = (i + 1) % byRemainder.length, used++) out[byRemainder[i].k]++;
  // Thin pools: a picture kind with few pictures gives slots back instead of repeating itself. Freed slots go to the other picture kind first
  // (while it has pictures to spare), then to the Library. Healthy pools are untouched, so Substack stays the heaviest.
  const picture = (['substack', 'digest'] as const).filter((k) => avail[k] && typeof pools[k] === 'number');
  let freed = 0;
  for (const k of picture) { const cap = slotCap(pools[k] as number); if (out[k] > cap) { freed += out[k] - cap; out[k] = cap; } }
  while (freed > 0) {
    const room = picture.filter((k) => out[k] < slotCap(pools[k] as number)).sort((a, b) => BASE_WEIGHTS[b] - BASE_WEIGHTS[a]);
    const to: SlotKind = room.length ? room[0] : avail.library ? 'library' : kinds.find((k) => k !== 'substack' && k !== 'digest') ?? (room[0] ?? picture[0] ?? kinds[0]);
    out[to]++; freed--;
  }
  return out;
}

/** Smooth weighted round-robin: spreads each kind evenly through the cycle. Deterministic. */
export function buildSlotTable(weights: Record<SlotKind, number>): SlotKind[] {
  const kinds = (Object.keys(weights) as SlotKind[]).filter((k) => weights[k] > 0);
  const total = kinds.reduce((s, k) => s + weights[k], 0);
  if (!total) return [];
  const cur: Record<string, number> = {};
  for (const k of kinds) cur[k] = 0;
  const table: SlotKind[] = [];
  for (let i = 0; i < total; i++) {
    for (const k of kinds) cur[k] += weights[k];
    let best = kinds[0];
    for (const k of kinds) if (cur[k] > cur[best]) best = k;
    cur[best] -= total;
    table.push(best);
  }
  return table;
}

export interface BigSlot {
  kind: SlotKind | null;
  slotIndex: number; // absolute slot number since epoch
  startMs: number;
  withinMs: number;
  /** How many earlier slots of this same kind have already played (for resume). */
  turnsBefore: number;
}

/** Which slot is on at nowMs, and how many earlier turns of that kind there were. */
export function bigSlotAt(nowMs: number, avail: Availability, pools: PoolSizes = {}): BigSlot {
  const table = buildSlotTable(weightsFor(avail, pools));
  const slotIndex = Math.floor(nowMs / SLOT_MS);
  const startMs = slotIndex * SLOT_MS;
  const withinMs = nowMs - startMs;
  if (!table.length) return { kind: null, slotIndex, startMs, withinMs, turnsBefore: 0 };
  const cycleIdx = Math.floor(slotIndex / table.length);
  const pos = slotIndex % table.length;
  const kind = table[pos];
  const perCycle = table.filter((k) => k === kind).length;
  const before = table.slice(0, pos).filter((k) => k === kind).length;
  return { kind, slotIndex, startMs, withinMs, turnsBefore: cycleIdx * perCycle + before };
}
