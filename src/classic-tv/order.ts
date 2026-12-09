import type { TcShow } from './types';

/** Show by show, in order: every episode of show 1 (season 1 first), then show 2, and so on. */
export const showByShowOrder = (shows: TcShow[]): string[] => shows.flatMap((s) => s.episodes.map((e) => e.id));

export interface TcProgress { last: string | null; byShow: Record<string, string> }
const KEY = 'ajn.classicTv.progress';
export const EMPTY_PROGRESS: TcProgress = { last: null, byShow: {} };

export function loadProgress(key: string = KEY): TcProgress {
  try {
    const r = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (r && typeof r === 'object' && typeof r.byShow === 'object' && r.byShow) return { last: typeof r.last === 'string' ? r.last : null, byShow: r.byShow as Record<string, string> };
  } catch { /* none or corrupt: start fresh */ }
  return EMPTY_PROGRESS;
}
export function saveProgress(p: TcProgress, key: string = KEY): void { try { localStorage.setItem(key, JSON.stringify(p)); } catch { /* storage blocked */ } }
export const recordEpisode = (p: TcProgress, showId: string, vid: string): TcProgress => ({ last: showId, byShow: { ...p.byShow, [showId]: vid } });

/** Where picking a show starts: the episode it was last on (if it is still in the list), else its first episode. */
export function startEpisodeId(show: TcShow, p: TcProgress): string | null {
  const remembered = p.byShow[show.id];
  if (remembered && show.episodes.some((e) => e.id === remembered)) return remembered;
  return show.episodes[0]?.id ?? null;
}
/** Where Start goes with nothing playing: the last show watched, else the first show. */
export function startShow(shows: TcShow[], p: TcProgress): TcShow | undefined {
  return shows.find((s) => s.id === p.last) ?? shows[0];
}
