/* Podcasters wall: tidy episode titles for the drawer list, search, and pages of 50. Display only: the video id and the full title are never changed
 * (the full title stays as the hover text and is what the player shows). */
import type { TcEpisode } from './types';

export const PAGE_SIZE = 50;

const Q = `['‘’"“”]`;
const RULES: RegExp[] = [
  new RegExp(`^${Q}Tucker Carlson Tonight${Q}\\s*(?:[:|]|\\s[-–—])?\\s*`, 'i'),   // 'Tucker Carlson Tonight': ...
  /^Tucker Carlson Tonight\s*(?:[:|]|\s[-–—]\s)\s*/i,
  new RegExp(`^${Q}Tucker Carlson Originals${Q}?\\s*[:|]\\s*`, 'i'),
  /^Tucker(?: Carlson)?\s*[:|]\s+/i,                                   // Tucker: ...   Tucker Carlson: ...
  /^Tucker Carlson\s[-–—]\s+/i,                              // Tucker Carlson - ...
  new RegExp(`^Tucker Carlson(?:'s|’s)\\s+(?=${Q})`, 'i'),         // Tucker Carlson's 'Final Exam': ...  ->  'Final Exam': ...
];
const SUFFIX = /\s+[|\-–—]\s+Tucker(?: Carlson)?(?: Network)?$/i;

/** 'Tucker: Where are the + people?' -> 'Where are the + people?'. Only strips the repeated Tucker name at the start (or ' | Tucker Carlson' at the end). */
export function tidyTitle(raw: string): string {
  const original = raw.trim();
  let t = original, changed = false;
  for (const r of RULES) { const n = t.replace(r, ''); if (n !== t) { t = n; changed = true; } }
  const s = t.replace(SUFFIX, ''); if (s !== t) { t = s; changed = true; }
  t = t.trim();
  if (!changed || t.length < 4) return original;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export const pageCount = (total: number, size = PAGE_SIZE): number => Math.max(1, Math.ceil(total / size));
export const clampPage = (page: number, total: number, size = PAGE_SIZE): number => Math.min(Math.max(0, page), pageCount(total, size) - 1);
export const pageOfIndex = (index: number, size = PAGE_SIZE): number => Math.max(0, Math.floor(index / size));
export function pageSlice<T>(rows: readonly T[], page: number, size = PAGE_SIZE): T[] { const p = clampPage(page, rows.length, size); return rows.slice(p * size, p * size + size); }

/** Episodes whose (tidy) title contains every word typed, in list order. */
export function matchEpisodes<T extends Pick<TcEpisode, 'title'>>(rows: readonly T[], query: string, tidy: boolean): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...rows];
  return rows.filter((e) => { const t = (tidy ? tidyTitle(e.title) : e.title).toLowerCase(); return words.every((w) => t.includes(w)); });
}
