/* "Around the app" panels for the large On Air panel: what is in other areas of the app, from data the page already has.
 * Pure. A panel with nothing real to show returns null and is left out of the rotation; nothing is invented or padded. */
import { classifyAjnMedia } from '../utils/ajnClassify';

export const AREA_TYPES = ['Fresh on AJN', 'New in Podcasts', 'On the radio', 'Music library'] as const;
export type AreaType = (typeof AREA_TYPES)[number];
export interface AreaItem { head: string; sub?: string }
export interface AreaPanel { type: AreaType; title: string; tag: string; items: AreaItem[] }

export interface AreaInputs {
  /** Denver date, YYYY-MM-DD. */
  todayIso: string;
  /** Turn number of the big panel (nowMs / dwell): picks which albums show, so each appearance differs. */
  turn: number;
  ajnAudio: ReadonlyArray<{ id?: string; url?: string; title?: string; mediaType?: string }>;
  newEpisodes: ReadonlyArray<{ showName: string; title: string; publishedMs: number | null }>;
  stations: readonly string[];
  liveStation: string | null;
  liveNow: { artist: string; title: string } | null;
  liveRecent: ReadonlyArray<{ artist: string; title: string }>;
  albums: ReadonlyArray<{ t: string; g?: string; n: number }>;
}

const MAX_ITEMS = 5;
const song = (s: { artist: string; title: string }): string => (s.artist ? `${s.artist} – ${s.title}` : s.title);
const denverStamp = (ms: number): string => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
const tidy = (t: string): string => t.replace(/\s+/g, ' ').trim();

function freshAjn(i: AreaInputs): AreaPanel | null {
  const rows: Array<{ key: string; date: string; hour: number; head: string; sub: string }> = [];
  const seen = new Set<string>();
  for (const it of i.ajnAudio) {
    if (!it.url || it.mediaType === 'video') continue;
    const c = classifyAjnMedia({ url: it.url, title: it.title });
    if (!c.showSlug || !c.airDate || c.needsReview || c.kind !== 'audio' || !c.fileKey || seen.has(c.fileKey)) continue;
    seen.add(c.fileKey);
    const name = c.showSlug === 'alex-jones' ? 'Alex Jones' : c.showSlug === 'war-room' ? 'War Room' : 'Sunday Night Live';
    const [y, m, d] = c.airDate.split('-').map(Number);
    const label = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(Date.UTC(y, m - 1, d)));
    rows.push({ key: c.fileKey, date: c.airDate, hour: c.hourNumber ?? 0, head: c.hourNumber === null ? `${name} · full show` : `${name} · hour ${c.hourNumber}`, sub: c.airDate === i.todayIso ? `${label} · today` : label });
  }
  rows.sort((a, b) => (a.date === b.date ? b.hour - a.hour : a.date < b.date ? 1 : -1) || (a.key < b.key ? -1 : 1));
  if (!rows.length) return null;
  return { type: 'Fresh on AJN', title: 'Fresh on AJN', tag: 'AJN', items: rows.slice(0, MAX_ITEMS).map((r) => ({ head: r.head, sub: r.sub })) };
}

function newPodcasts(i: AreaInputs): AreaPanel | null {
  const eps = i.newEpisodes.filter((e) => e.showName && e.title).slice().sort((a, b) => (b.publishedMs ?? 0) - (a.publishedMs ?? 0));
  if (!eps.length) return null;
  return { type: 'New in Podcasts', title: 'New in Podcasts', tag: 'PODCASTS', items: eps.slice(0, MAX_ITEMS).map((e) => ({ head: e.showName, sub: `${tidy(e.title)}${e.publishedMs ? ` · ${denverStamp(e.publishedMs)}` : ''}` })) };
}

function radio(i: AreaInputs): AreaPanel | null {
  if (!i.stations.length) return null;
  const items: AreaItem[] = i.stations.map((s) => ({
    head: s,
    sub: s === i.liveStation && i.liveNow ? `Live now · ${song(i.liveNow)}` : 'Live stream',
  }));
  const recent = i.liveStation ? i.liveRecent.filter((r) => r.title).slice(0, Math.max(0, MAX_ITEMS - items.length)) : [];
  for (const r of recent) items.push({ head: 'Just played', sub: song(r) });
  return { type: 'On the radio', title: 'On the radio', tag: 'RADIO', items: items.slice(0, MAX_ITEMS) };
}

function musicLibrary(i: AreaInputs): AreaPanel | null {
  const albums = i.albums.filter((a) => a.t && a.n > 0);
  if (!albums.length) return null;
  const take = Math.min(4, albums.length);
  const start = (((i.turn * take) % albums.length) + albums.length) % albums.length;
  const items = Array.from({ length: take }, (_, k) => albums[(start + k) % albums.length]).map((a) => ({ head: tidy(a.t), sub: `${a.g ? `${a.g} · ` : ''}${a.n} tracks` }));
  return { type: 'Music library', title: 'From the Music Library', tag: 'MUSIC', items };
}

const BUILDERS: Record<AreaType, (i: AreaInputs) => AreaPanel | null> = { 'Fresh on AJN': freshAjn, 'New in Podcasts': newPodcasts, 'On the radio': radio, 'Music library': musicLibrary };

export const isAreaType = (t: string): t is AreaType => (AREA_TYPES as readonly string[]).includes(t);
export const areaPanel = (type: AreaType, i: AreaInputs): AreaPanel | null => BUILDERS[type](i);
/** The areas that have something real to show right now, in the fixed order. */
export const availableAreas = (i: AreaInputs): AreaType[] => AREA_TYPES.filter((t) => BUILDERS[t](i) !== null);
