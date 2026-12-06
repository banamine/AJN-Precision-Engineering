/* ONE genre list for Classic TV shows. The names are the ones the Shows page already uses (its "TV Classics" genre pills), plus the
 * talk, cartoon and documentary genres from its other channels, so Shows and Classic TV cannot drift apart: the test in genres.test.ts
 * fails if a Shows pill is missing here, or a Classic TV show has no genre. The mapping itself lives in src/data/classicTvGenres.json. */
import data from '../data/classicTvGenres.json';

export const CLASSIC_TV_GENRES: readonly string[] = data.genres;
const BY_TITLE = data.byTitle as Record<string, string>;
export const UNSORTED = 'Other';

/** Genre of a Classic TV show title; 'Other' when a new show has not been given one yet (the test catches that before it ships). */
export const genreOfTitle = (title: string): string => BY_TITLE[title] ?? UNSORTED;
