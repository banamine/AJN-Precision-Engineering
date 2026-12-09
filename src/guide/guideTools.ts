/* Shared guide helpers: title search filtering, bookmark ID generation, and Watch Later re-exports. */
import { loadWatchLater, saveWatchLater, addWatchLater, removeWatchLater, isInWatchLater, type WatchLaterItem } from '../utils/watchLater';

export function matchesTitle(query: string, channelName: string, programTitles: string[]): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const combined = [channelName, ...programTitles].join(' ').toLowerCase();
  return words.every((w) => combined.includes(w));
}

export function bookmarkId(guideId: string, channelId: string, programId: string): string {
  return `guide:${guideId}:${channelId}:${programId}`;
}

export { loadWatchLater, saveWatchLater, addWatchLater, removeWatchLater, isInWatchLater };
export type { WatchLaterItem };
