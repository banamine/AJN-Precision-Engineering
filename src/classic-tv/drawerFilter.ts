/* Pure filtering for the Classic TV drawer: genre + source + one top-level search. A search looks through ALL shows (it ignores the genre and
 * source choices) so a title is never hidden by a filter; the matching rows say which genre and source they are in. */
import { genreOfTitle } from '../shared/genres';
import type { TcShow } from './types';

export interface DrawerFilter { genre: string; source: string; query: string }
export const NO_DRAWER_FILTER: DrawerFilter = { genre: 'All', source: 'All', query: '' };
export const genreOfShow = (s: Pick<TcShow, 'title'>): string => genreOfTitle(s.title);

export const searching = (f: DrawerFilter): boolean => f.query.trim().length > 0;

const byTitle = (a: TcShow, b: TcShow) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' });
/** A to Z by title, so a show is easy to find by eye. */
export function filterShows(shows: readonly TcShow[], f: DrawerFilter): TcShow[] {
  const q = f.query.trim().toLowerCase();
  const rows = q ? shows.filter((s) => s.title.toLowerCase().includes(q))
    : shows.filter((s) => (f.genre === 'All' || genreOfShow(s) === f.genre) && (f.source === 'All' || s.source === f.source));
  return [...rows].sort(byTitle);
}
/** Counts for the genre buttons: respect the chosen source (and not the genre itself). */
export function genreCounts(shows: readonly TcShow[], source: string, genres: readonly string[]): Array<[string, number]> {
  const pool = shows.filter((s) => source === 'All' || s.source === source);
  return [['All', pool.length], ...genres.map((g): [string, number] => [g, pool.filter((s) => genreOfShow(s) === g).length]).filter(([, n]) => n > 0)];
}
/** Counts for the source buttons: respect the chosen genre. */
export function sourceCounts(shows: readonly TcShow[], genre: string): Array<[string, number]> {
  const pool = shows.filter((s) => genre === 'All' || genreOfShow(s) === genre);
  const m = new Map<string, number>(); for (const s of pool) m.set(s.source, (m.get(s.source) ?? 0) + 1);
  return [['All', pool.length], ...[...m.entries()].sort((a, b) => b[1] - a[1])];
}
