import { useMemo } from 'react';
import { useAjnFeeds } from './useAjnFeeds';
import { pickLatestFullShows, pickNewerHours, SHORTCUT_SHOWS, type FeedItemLike, type LatestFullShow, type LatestHours } from '../utils/latestFullShows';

export type LatestFullShowsState =
  | { status: 'loading' }
  | { status: 'ready'; shows: LatestFullShow[]; hours: LatestHours[] }
  | { status: 'error'; message: string };

/** Today's date in Denver (the AJN broadcast timezone), as YYYY-MM-DD. */
export function denverIsoDate(ms: number = Date.now()): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  return p;
}

/** Reads the shared AJN feed store (no own fetch). Newest whole show of each, plus any hours that are newer than that whole show. */
export function useLatestFullShows(): LatestFullShowsState {
  const feeds = useAjnFeeds();
  return useMemo<LatestFullShowsState>(() => {
    if (feeds.data) {
      const byFeed: Record<string, FeedItemLike[]> = {};
      for (const s of SHORTCUT_SHOWS) byFeed[s.feedId] = feeds.data.items.filter((i) => i.feedId === s.feedId);
      const shows = pickLatestFullShows(byFeed);
      const hours = pickNewerHours(feeds.data.items.filter((i) => i.feedId === 'AJNHourlyAudio'), shows, denverIsoDate());
      if (shows.length > 0 || hours.length > 0) return { status: 'ready', shows, hours };
    }
    if (feeds.status === 'loading') return { status: 'loading' };
    return { status: 'error', message: feeds.error ?? 'AJN feeds are unavailable.' };
  }, [feeds.data, feeds.status, feeds.error]);
}
