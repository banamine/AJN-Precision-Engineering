/* Quick Finder: one typed search over the whole local library (songs, artists, albums, concerts, FM broadcasts, library items, genres, years).
 * Live radio stations come from the server directory (/api/live-radio/stations) and are merged in by the component, always listed first.
 * Pure and synchronous so it can be tested: the component loads the manifests lazily and passes them in. */
import { foldText } from './suggest';

export type FinderKind = 'song' | 'artist' | 'album' | 'concert' | 'broadcast' | 'library' | 'genre' | 'year' | 'station';
export interface FinderPlay { src: string; title: string; subtitle?: string; mediaType: 'audio' | 'video'; channelId?: string; guideId?: string; programId?: string }
export interface FinderEntry {
  id: string; kind: FinderKind; title: string; sub: string; artist?: string; genre?: string; year?: number;
  /** Folded haystack: every searchable word of the entry. */
  hay: string; play?: FinderPlay; /** genre / year / artist rows set a new query instead of playing. */ jump?: string;
}
export const KIND_LABEL: Record<FinderKind, string> = { station: 'Live radio', song: 'Songs', artist: 'Artists / bands', album: 'Albums', concert: 'Concerts', broadcast: 'FM broadcasts', library: 'Library', genre: 'Genres', year: 'Years' };
export const KIND_ORDER: FinderKind[] = ['station', 'song', 'artist', 'album', 'concert', 'broadcast', 'library', 'genre', 'year'];

const hay = (...parts: Array<string | number | undefined | null>): string => foldText(parts.filter((p) => p !== undefined && p !== null && p !== '').join(' · '));
const dl = (item: string, path: string): string => `/download/${encodeURIComponent(item)}/${path.split('/').map(encodeURIComponent).join('/')}`;
const yearOf = (s: string | undefined): number | undefined => { const m = /(19|20)\d{2}/.exec(s ?? ''); return m ? Number(m[0]) : undefined; };
/** "01. Artist - Title.mp3" -> { artist, title } (no artist when there is no " - "). */
export function songFromFile(file: string): { artist: string; title: string } {
  const base = (file.split('/').pop() ?? file).replace(/\.[a-z0-9]{2,4}$/i, '').replace(/^\d+\s*[.\-)]\s*/, '').trim();
  const i = base.indexOf(' - ');
  return i > 0 ? { artist: base.slice(0, i).trim(), title: base.slice(i + 3).trim() } : { artist: '', title: base };
}

export interface FinderSources {
  onAirSongs?: ReadonlyArray<{ id: string; file: string; artist: string; title: string; genre: string; durationSec?: number | null }>;
  albums?: ReadonlyArray<{ i: string; t: string; g?: string; y?: number; tr: ReadonlyArray<readonly [string, number, number, number]> }>;
  concerts?: ReadonlyArray<{ id: string; name: string; genre: string; concerts: ReadonlyArray<{ id: string; title: string; date?: string; tracks: ReadonlyArray<{ f: string; t: string; n: number }> }> }>;
  broadcasts?: ReadonlyArray<{ id: string; title: string; date?: string; creator?: string; tracks: ReadonlyArray<{ f: string; t: string; n: number }> }>;
  library?: ReadonlyArray<{ id: string; identifier: string; title: string; mediaType?: string; year?: number; path?: string; categoryIds?: string[] }>;
}
const ONAIR_GENRE: Record<string, string> = { pop: 'Pop & Hits', kpop: 'Pop & Hits', country: 'Country & Folk', classic: 'Oldies & Live', 'classic-favs': 'Pop & Hits', latin: 'Latin & Reggae', 'hiphop-rnb': 'Hip-Hop & R&B', originals: 'Originals' };

export function buildFinderIndex(src: FinderSources): FinderEntry[] {
  const out: FinderEntry[] = []; const artists = new Map<string, number>(); const genres = new Map<string, number>(); const years = new Map<number, number>();
  const note = (artist: string | undefined, genre: string | undefined, year: number | undefined) => {
    if (artist) artists.set(artist, (artists.get(artist) ?? 0) + 1);
    if (genre) genres.set(genre, (genres.get(genre) ?? 0) + 1);
    if (year) years.set(year, (years.get(year) ?? 0) + 1);
  };
  for (const s of src.onAirSongs ?? []) {
    const genre = ONAIR_GENRE[s.genre] ?? s.genre; note(s.artist, genre, undefined);
    out.push({ id: s.id, kind: 'song', title: s.title, sub: `${s.artist} · ${genre}`, artist: s.artist, genre, hay: hay(s.artist, s.title, genre, 'song'),
      play: { src: s.file, title: `${s.artist} - ${s.title}`, subtitle: 'AJN songs', mediaType: 'audio' } });
  }
  for (const a of src.albums ?? []) {
    const year = a.y ?? yearOf(a.t); note(undefined, a.g, year);
    out.push({ id: `album:${a.i}`, kind: 'album', title: a.t, sub: [a.g, year].filter(Boolean).join(' · '), genre: a.g, year, hay: hay(a.t, a.g, year, 'album'),
      play: a.tr[0] ? { src: dl(a.i, a.tr[0][0]), title: songFromFile(a.tr[0][0]).title, subtitle: a.t, mediaType: 'audio', programId: `${a.i}::1` } : undefined });
    a.tr.forEach((t, idx) => {
      if (!t[2] || t[2] < 30) return; const sg = songFromFile(t[0]); note(sg.artist, undefined, undefined);
      out.push({ id: `${a.i}::${idx + 1}`, kind: 'song', title: sg.title, sub: `${sg.artist || a.t}${a.g ? ` · ${a.g}` : ''}`, artist: sg.artist || undefined, genre: a.g, year,
        hay: hay(sg.artist, sg.title, a.t, a.g, year, 'song'), play: { src: dl(a.i, t[0]), title: sg.artist ? `${sg.artist} - ${sg.title}` : sg.title, subtitle: a.t, mediaType: 'audio', programId: `${a.i}::${idx + 1}` } });
    });
  }
  for (const p of src.concerts ?? []) for (const c of p.concerts) {
    const year = yearOf(c.date) ?? yearOf(c.title); note(undefined, p.genre, year);
    const t0 = c.tracks[0]; out.push({ id: `concert:${c.id}`, kind: 'concert', title: c.title, sub: [p.genre, year].filter(Boolean).join(' · '), genre: p.genre, year, hay: hay(c.title, p.genre, year, c.date, 'concert live'),
      play: t0 ? { src: dl(c.id, t0.f), title: t0.t, subtitle: c.title, mediaType: 'audio', programId: `${c.id}::${t0.n}` } : undefined });
  }
  for (const b of src.broadcasts ?? []) {
    const year = yearOf(b.date) ?? yearOf(b.title); const t0 = b.tracks[0]; note(undefined, 'FM Broadcasts', year);
    out.push({ id: `fm:${b.id}`, kind: 'broadcast', title: b.title, sub: [b.creator, year].filter(Boolean).join(' · '), genre: 'FM Broadcasts', year, hay: hay(b.title, b.creator, year, 'fm broadcast aircheck'),
      play: t0 ? { src: dl(b.id, t0.f), title: t0.t, subtitle: b.title, mediaType: 'audio', programId: `${b.id}::${t0.n}` } : undefined });
  }
  for (const it of src.library ?? []) {
    if (!it.path) continue; note(undefined, undefined, it.year);
    out.push({ id: `lib:${it.id}`, kind: 'library', title: it.title, sub: [it.mediaType, it.year, it.categoryIds?.[0]].filter(Boolean).join(' · '), year: it.year, hay: hay(it.title, it.year, it.categoryIds?.join(' '), it.mediaType),
      play: { src: it.path, title: it.title, subtitle: 'Library', mediaType: it.mediaType === 'video' ? 'video' : 'audio' } });
  }
  for (const [a, n] of artists) out.push({ id: `artist:${a}`, kind: 'artist', title: a, sub: `${n} song${n === 1 ? '' : 's'}`, artist: a, hay: hay(a, 'artist band'), jump: a });
  for (const [g, n] of genres) out.push({ id: `genre:${g}`, kind: 'genre', title: g, sub: `${n} item${n === 1 ? '' : 's'}`, genre: g, hay: hay(g, 'genre'), jump: g });
  for (const [y, n] of years) out.push({ id: `year:${y}`, kind: 'year', title: String(y), sub: `${n} item${n === 1 ? '' : 's'}`, year: y, hay: hay(y, 'year'), jump: String(y) });
  return out;
}

const score = (e: FinderEntry, words: string[], q: string): number => {
  if (!words.every((w) => e.hay.includes(w))) return -1;
  const t = foldText(e.title); let s = 1;
  if (t === q) s += 6; else if (t.startsWith(q)) s += 4; else if (t.includes(q)) s += 2;
  if (e.artist && foldText(e.artist).startsWith(q)) s += 3;
  if (e.kind === 'artist' || e.kind === 'genre' || e.kind === 'year') s += 0.5;
  return s;
};
/** Entries matching every typed word. `kind` limits the type; results are best-first. */
export function finderSearch(index: readonly FinderEntry[], query: string, kind: FinderKind | 'all' = 'all', limit = 40): FinderEntry[] {
  const q = foldText(query).replace(/\s+/g, ' ').trim(); if (!q) return [];
  const words = q.split(' ');
  return index.filter((e) => kind === 'all' || e.kind === kind).map((e) => ({ e, s: score(e, words, q) })).filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s || a.e.title.localeCompare(b.e.title)).slice(0, limit).map((x) => x.e);
}
/** Autofill: titles / artists / genres that START with the typed text (or a word of it), distinct, shortest first. */
export function finderSuggest(index: readonly FinderEntry[], query: string, limit = 8): string[] {
  const q = foldText(query).replace(/\s+/g, ' ').trim(); if (q.length < 2) return [];
  const seen = new Set<string>(); const hits: string[] = [];
  for (const e of index) {
    const names = e.kind === 'song' ? [e.artist ?? '', e.title] : [e.title];
    for (const n of names) { const f = foldText(n); if (!n || seen.has(f)) continue; if (f.startsWith(q) || f.split(' ').some((w) => w.startsWith(q))) { seen.add(f); hits.push(n); } }
  }
  return hits.sort((a, b) => a.length - b.length || a.localeCompare(b)).slice(0, limit);
}
