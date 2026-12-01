import type { WallLoad, WallTrack } from './types';

const VID = /^[A-Za-z0-9_-]{11}$/;

/** Parse the resolver output. Never invents tracks: bad rows are counted and dropped. */
export function parseWallJson(text: string): WallLoad {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { tracks: [], skipped: 0, error: 'music_wall.json is missing or is not valid JSON (the server may have returned a web page instead).' }; }
  if (!Array.isArray(raw)) return { tracks: [], skipped: 0, error: 'music_wall.json must be a list of tracks.' };
  const tracks: WallTrack[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const r of raw as Array<Record<string, unknown>>) {
    const picks = Array.isArray(r?.picks) ? (r.picks as Array<Record<string, unknown>>).filter((p) => typeof p?.vid === 'string' && VID.test(p.vid as string)) : [];
    if (typeof r?.id !== 'string' || typeof r?.title !== 'string' || typeof r?.artist !== 'string' || !picks.length || seen.has(r.id)) { skipped++; continue; }
    seen.add(r.id);
    tracks.push({ id: r.id, genre: typeof r.genre === 'string' ? r.genre : 'Other', artist: r.artist, title: r.title, picks: picks as unknown as WallTrack['picks'] });
  }
  if (!tracks.length) return { tracks, skipped, error: 'music_wall.json has no playable tracks yet. Run the resolver (tools/music-wall/resolve.py) first.' };
  return { tracks, skipped, error: null };
}

export async function loadWall(): Promise<WallLoad> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}music_wall.json`, { cache: 'no-cache' });
    if (!res.ok) return { tracks: [], skipped: 0, error: `music_wall.json not found (HTTP ${res.status}). Put it in public/ and rebuild.` };
    return parseWallJson(await res.text());
  } catch (e) {
    return { tracks: [], skipped: 0, error: `Could not load music_wall.json: ${e instanceof Error ? e.message : String(e)}` };
  }
}
