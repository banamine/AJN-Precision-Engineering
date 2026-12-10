// Small saved-in-this-browser preferences shared by Main Guide View and the Discover mini guide.
// Storage can be missing or throw; every read falls back to "nothing saved" and every write is best-effort.
/** Every guide the original TV Guide offers (server guide ids). */
export const GUIDE_TAB_IDS = ['live-tv', 'cable-tv', 'classic-tv', 'movies-classics-vault', 'old-british-tv', 'canadian-cinema', 'science-documentaries', 'audio-podcasts', 'ajn-archive-special-feeds'] as const;
export type GuideTab = typeof GUIDE_TAB_IDS[number];
export const isGuideTab = (v: unknown): v is GuideTab => typeof v === 'string' && (GUIDE_TAB_IDS as readonly string[]).includes(v);
export const FAV_GROUP = '★ Favorites';
const FAV_KEY = 'ajn.mainGuide.favs.v1';
const LAST_KEY = 'ajn.mainGuide.last.v1';

export const favId = (tab: string, channelId: string): string => `${tab}:${channelId}`;

export function readFavs(): string[] {
  try {
    const raw = localStorage.getItem(FAV_KEY); if (!raw) return [];
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 500) : [];
  } catch { return []; }
}
export function toggleFav(id: string): string[] {
  const cur = readFavs();
  const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
  try { localStorage.setItem(FAV_KEY, JSON.stringify(next)); } catch { /* lasts this visit only */ }
  return next;
}

export interface LastView { tab: GuideTab | 'pages'; group: string }
export function readLast(): LastView | null {
  try {
    const raw = localStorage.getItem(LAST_KEY); if (!raw) return null;
    const p = JSON.parse(raw) as Partial<LastView>;
    if ((isGuideTab(p.tab) || p.tab === 'pages') && typeof p.group === 'string') return { tab: p.tab, group: p.group };
  } catch { /* unreadable: open normally */ }
  return null;
}
export function writeLast(v: LastView): void { try { localStorage.setItem(LAST_KEY, JSON.stringify(v)); } catch { /* ignore */ } }
