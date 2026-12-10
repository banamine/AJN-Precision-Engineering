import type { TcEpisode, TcLoad, TcSeason, TcShow } from './types';

const VID = /^[A-Za-z0-9_-]{11}$/;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'show';
/** The id a Classic TV show gets (source + title). Cross-links use it, so it lives in one place. */
export const showIdFor = (source: string, title: string): string => `${slug(source)}--${slug(title)}`;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Parse the resolver output. Never invents episodes: bad rows are counted and dropped. Same show title in two places is merged. */
export function parseTcJson(text: string, file = 'tc_classics.json', tool = 'tools/classic-tv/resolve.py'): TcLoad {
  const none = (error: string): TcLoad => ({ shows: [], skipped: 0, built: null, error });
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return none(`${file} is missing or is not valid JSON (the server may have returned a web page instead). Run ${tool}, then put ${file} in public/.`); }
  if (!isObj(raw) || !Array.isArray(raw.shows)) return none(`${file} must look like {"shows": [...]}. Re-run ${tool}.`);
  const seen = new Set<string>();
  const byShow = new Map<string, { title: string; source: string; seasons: Map<string, { label: string; season: number | null; rows: Array<{ vid: string; title: string; dur: number }> }> }>();
  let skipped = 0;
  for (const s of raw.shows) {
    if (!isObj(s) || typeof s.show !== 'string' || !s.show.trim() || !Array.isArray(s.seasons)) { skipped++; continue; }
    const title = s.show.trim();
    const source = typeof s.source === 'string' && s.source.trim() ? s.source.trim() : 'Other';   // which channel/playlist it came from (set by resolve.py)
    const sid = showIdFor(source, title);
    const entry = byShow.get(sid) ?? { title, source, seasons: new Map() };
    byShow.set(sid, entry);
    for (const se of s.seasons) {
      if (!isObj(se) || !Array.isArray(se.episodes)) { skipped++; continue; }
      const num = typeof se.season === 'number' && Number.isFinite(se.season) && se.season > 0 ? Math.floor(se.season) : null;
      const key = num === null ? 'x' : String(num);
      const bucket = entry.seasons.get(key) ?? { label: num === null ? 'Episodes' : `Season ${num}`, season: num, rows: [] };
      entry.seasons.set(key, bucket);
      for (const e of se.episodes) {
        const vid = isObj(e) && typeof e.vid === 'string' ? e.vid : '';
        const dur = isObj(e) && typeof e.dur === 'number' && Number.isFinite(e.dur) && e.dur >= 0 ? e.dur : 0;
        if (!isObj(e) || !VID.test(vid) || seen.has(vid) || typeof e.title !== 'string' || !e.title.trim() || e.embed_verified === false) { skipped++; continue; }
        seen.add(vid);
        bucket.rows.push({ vid, title: e.title.trim(), dur });
      }
    }
  }
  const shows: TcShow[] = [];
  for (const [id, entry] of byShow) {
    const seasons: TcSeason[] = [...entry.seasons.entries()]
      .filter(([, b]) => b.rows.length > 0)
      .sort((a, b) => (a[1].season ?? 1e9) - (b[1].season ?? 1e9))
      .map(([key, b]): TcSeason => ({
        key: `${id}:${key}`, label: b.label, season: b.season,
        episodes: b.rows.map((r, i): TcEpisode => ({ id: r.vid, vid: r.vid, title: r.title, dur: r.dur, showId: id, showTitle: entry.title, season: b.season, seasonLabel: b.label, n: i + 1, seasonSize: b.rows.length })),
      }));
    if (seasons.length) shows.push({ id, title: entry.title, source: entry.source, seasons, episodes: seasons.flatMap((s) => s.episodes) });
  }
  shows.sort((a, b) => a.source.localeCompare(b.source) || a.title.localeCompare(b.title));
  const built = typeof raw.built === 'string' ? raw.built : null;
  if (!shows.length) return { shows, skipped, built, error: `${file} has no playable episodes yet. Run ${tool}, then put ${file} in public/ and rebuild.` };
  return { shows, skipped, built, error: null };
}

export async function loadTcFile(file: string, tool: string): Promise<TcLoad> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}${file}`, { cache: 'no-cache' });
    if (!res.ok) return { shows: [], skipped: 0, built: null, error: `${file} not found (HTTP ${res.status}). Put it in public/ and rebuild.` };
    return parseTcJson(await res.text(), file, tool);
  } catch (e) {
    return { shows: [], skipped: 0, built: null, error: `Could not load ${file}: ${e instanceof Error ? e.message : String(e)}` };
  }
}
export const loadTcClassics = (): Promise<TcLoad> => loadTcFile('tc_classics.json', 'tools/classic-tv/resolve.py');

/** One main list plus extra lists (Podcasters: Tucker + one file per person). A missing EXTRA list is named in `notes` and the rest still plays; a missing MAIN list is the error.
 * `rank` puts the extra lists' shows in the order you want (titles not named go last). */
export async function loadTcFiles(file: string, extras: readonly string[], tool: string, extraTool: string, rank: readonly string[] = []): Promise<TcLoad> {
  const main = await loadTcFile(file, tool);
  if (main.error || !extras.length) return main;
  const more = await Promise.all(extras.map((f) => loadTcFile(f, extraTool)));
  const notes: string[] = [];
  const added: TcShow[] = [];
  let skipped = main.skipped, built = main.built;
  more.forEach((m) => {
    if (m.error) { notes.push(m.error); return; }
    skipped += m.skipped; if (m.built && (!built || m.built > built)) built = m.built;
    const r = (t: string) => { const k = rank.indexOf(t); return k < 0 ? rank.length : k; };
    added.push(...[...m.shows].sort((a, b) => r(a.title) - r(b.title)));
  });
  return { shows: [...main.shows, ...added], skipped, built, error: null, notes };
}
