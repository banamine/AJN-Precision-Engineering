// AJN On Air Phase 1: derive the daytime podcast loop from config.
// Uses the fields already in podcastSources.json (enabled, dailyMode, dailyPriority).
// Never hardcode the show count (18/19): use dailyLoopSources(...).length.
export interface PodcastSourceLike {
  id?: string;
  name?: string;
  enabled?: boolean;
  dailyMode?: string;
  dailyPriority?: number;
}

export function isDailyLoopSource(s: PodcastSourceLike): boolean {
  return s.enabled !== false && s.dailyMode !== 'exclude' && typeof s.dailyPriority === 'number';
}

export function dailyLoopSources<T extends PodcastSourceLike>(sources: readonly T[]): T[] {
  return sources.filter(isDailyLoopSource).sort((a, b) => (a.dailyPriority as number) - (b.dailyPriority as number));
}

export function directoryOnlySources<T extends PodcastSourceLike>(sources: readonly T[]): T[] {
  return sources.filter((s) => s.enabled !== false && !isDailyLoopSource(s));
}
