/* Shared song identity for library-wide dedupe. Pure functions, no I/O.
 * exactKey  = artist + full title (mix name included). baseKey = same, with ONLY version/mix parentheticals removed,
 * so "(I've Had) The Time of My Life" and "Blue (Da Ba Dee)" keep their real title parts. */
export const MIX_WORDS = /\b(?:mix|remix|edit|version|extended|maxi|club|radio|dub|instrumental|live|remaster(?:ed)?|single|album|12\s*(?:"|''|inch)|7\s*(?:"|''|inch)|feat\.?|ft\.?)\b/i;
export const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');
export const artistKey = (a: string): string => fold(a.replace(/^the\s+/i, ''));
const PAREN = /\(([^()]*)\)|\[([^\[\]]*)\]/g;
export function mixTag(title: string): string {
  const tags: string[] = []; for (const m of title.matchAll(PAREN)) { const t = m[1] ?? m[2] ?? ''; if (MIX_WORDS.test(t)) tags.push(fold(t)); } return tags.sort().join('+');
}
export function baseTitle(title: string): string { return title.replace(PAREN, (all, a, b) => (MIX_WORDS.test(a ?? b ?? '') ? ' ' : all)); }
export const exactKey = (artist: string, title: string): string => `${artistKey(artist)}|${fold(title)}`;
export const baseKey = (artist: string, title: string): string => `${artistKey(artist)}|${fold(baseTitle(title))}`;
export const DURATION_BAND_SEC = 3;
