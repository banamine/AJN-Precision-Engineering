import type { HearingClip, HearingsLoad } from './types';

export const MAX_CLIP_SEC = 12 * 60;   // user decision 2026-12-05: cap at 12 minutes, Shorts included
const VID = /^[A-Za-z0-9_-]{11}$/;

/** Parse the resolver output. Never invents clips: bad rows are counted and dropped, with the reason kept in the count only. */
export function parseHearingsJson(text: string): HearingsLoad {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { clips: [], skipped: 0, error: 'hearings_wall.json is missing or is not valid JSON (the server may have returned a web page instead). Run tools/hearings-wall/resolve.py and put the result in public/.' }; }
  if (!Array.isArray(raw)) return { clips: [], skipped: 0, error: 'hearings_wall.json must be a list of clips.' };
  const clips: HearingClip[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const r of raw as Array<Record<string, unknown>>) {
    const vid = typeof r?.vid === 'string' ? r.vid : '';
    const live = r?.live === true;
    const dur = typeof r?.dur === 'number' && Number.isFinite(r.dur) ? r.dur : 0;
    const lengthOk = live ? true : dur > 0 && dur <= MAX_CLIP_SEC;
    if (!VID.test(vid) || seen.has(vid) || typeof r?.title !== 'string' || !r.title.trim() || typeof r?.outlet !== 'string' || !r.outlet.trim()
      || !lengthOk || r?.embed_verified === false) { skipped++; continue; }
    seen.add(vid);
    clips.push({ id: vid, vid, title: r.title.trim(), outlet: r.outlet.trim(), published: typeof r.published === 'string' && r.published ? r.published : null, dur: live ? 0 : dur, short: r.short === true, live });
  }
  if (!clips.length) return { clips, skipped, error: 'hearings_wall.json has no playable clips yet. Run tools/hearings-wall/resolve.py (see tools/hearings-wall/README.md), then put hearings_wall.json in public/ and rebuild.' };
  return { clips, skipped, error: null };
}

export async function loadHearings(): Promise<HearingsLoad> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}hearings_wall.json`, { cache: 'no-cache' });
    if (!res.ok) return { clips: [], skipped: 0, error: `hearings_wall.json not found (HTTP ${res.status}). Put it in public/ and rebuild.` };
    return parseHearingsJson(await res.text());
  } catch (e) {
    return { clips: [], skipped: 0, error: `Could not load hearings_wall.json: ${e instanceof Error ? e.message : String(e)}` };
  }
}
