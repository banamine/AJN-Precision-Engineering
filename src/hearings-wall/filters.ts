import type { HearingClip, LengthFilter, Region, Section } from './types';
import { topicOfClip as topicOf } from './topic';

export interface Filters { offOutlets: ReadonlySet<string>; topic: string; length: LengthFilter; query: string; section: 'All' | Section; region: 'All' | Region }
export const NO_FILTERS: Filters = { offOutlets: new Set(), topic: 'All', length: 'all', query: '', section: 'All', region: 'All' };

/** true when any filter differs from NO_FILTERS (outlet off, topic picked, length picked, or search text) */
export const filtersActive = (f: Filters): boolean => f.offOutlets.size > 0 || f.topic !== 'All' || f.length !== 'all' || f.query.trim() !== '' || f.section !== 'All' || f.region !== 'All';

export function filterClips(clips: HearingClip[], f: Filters): HearingClip[] {
  const q = f.query.trim().toLowerCase();
  return clips.filter((c) =>
    !f.offOutlets.has(c.outlet)
    && (f.section === 'All' || (c.section ?? 'hearing') === f.section)
    && (f.region === 'All' || (c.region ?? 'US') === f.region)
    && (f.topic === 'All' || topicOf(c) === f.topic)
    && (f.length === 'all' || (f.length === 'shorts' ? c.short : !c.short))
    && (!q || `${c.outlet} ${c.title}`.toLowerCase().includes(q)));
}

export function outletCounts(clips: HearingClip[]): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const c of clips) m.set(c.outlet, (m.get(c.outlet) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
export function topicCounts(clips: HearingClip[]): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const c of clips) { const t = topicOf(c); m.set(t, (m.get(t) ?? 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
