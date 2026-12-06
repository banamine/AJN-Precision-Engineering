/* CROSS-REFERENCE between the Shows page (Archive.org shows) and Classic TV (YouTube shows).
 * The list of "same show" pairs is src/data/showCrossRef.json, approved by the user; nothing is matched by name at run time.
 * Each side keeps its own data; this file only finds the other side's entry and builds honest labels from real counts. */
import raw from '../data/showCrossRef.json';
import drawers from '../data/showDrawers.json';
import { showIdFor } from '../classic-tv/data';

export interface CrossLink { classicId: string; classicSource: string; classicShow: string; archiveIds: string[] }
interface Raw { classic: { source: string; show: string }; archive: string[] }

export const CROSS_LINKS: CrossLink[] = (raw.links as Raw[]).map((l) => ({ classicId: showIdFor(l.classic.source, l.classic.show), classicSource: l.classic.source, classicShow: l.classic.show, archiveIds: l.archive }));

const ARCHIVE = new Map((drawers.shows as Array<{ id: string; title: string; episodes: number }>).map((s) => [s.id, s]));

export const linkForClassic = (classicId: string): CrossLink | undefined => CROSS_LINKS.find((l) => l.classicId === classicId);
export const linkForArchive = (archiveId: string): CrossLink | undefined => CROSS_LINKS.find((l) => l.archiveIds.includes(archiveId));
export const archiveInfo = (archiveId: string): { id: string; title: string; episodes: number } | undefined => ARCHIVE.get(archiveId);

/** "12 episodes" from a real count, or '' when the count is not known (never a guessed number) */
export const countText = (n: number | null | undefined): string => (typeof n === 'number' && Number.isFinite(n) ? `${n.toLocaleString()} episode${n === 1 ? '' : 's'}` : '');

/** page address for a show on another page, e.g. #classic-tv?show=classic-tv-channel--dick-tracy */
export const showHash = (page: 'classic-tv' | 'shows', id: string): string => `#${page}?show=${encodeURIComponent(id)}`;
/** the ?show= id in a page address, or null */
export function readShowParam(hash: string): string | null {
  const q = hash.indexOf('?'); if (q < 0) return null;
  const v = new URLSearchParams(hash.slice(q + 1)).get('show');
  return v && v.trim() ? v : null;
}
