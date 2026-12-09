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
    const unknownLen = r?.unknownLen === true;
    const lengthOk = live || unknownLen ? true : dur > 0 && dur <= MAX_CLIP_SEC;
    if (!VID.test(vid) || seen.has(vid) || typeof r?.title !== 'string' || !r.title.trim() || typeof r?.outlet !== 'string' || !r.outlet.trim()
      || !lengthOk || r?.embed_verified === false) { skipped++; continue; }
    seen.add(vid);
    clips.push({ id: vid, vid, title: r.title.trim(), outlet: r.outlet.trim(), published: typeof r.published === 'string' && r.published ? r.published : null, dur: live || unknownLen ? 0 : dur, short: r.short === true, live,
      ...(r.section === 'live' || r.section === 'hearing' || r.section === 'clip' ? { section: r.section } : {}),
      ...(r.region === 'US' || r.region === 'CA' ? { region: r.region } : {}),
      ...(typeof r.tier === 'string' && r.tier ? { tier: r.tier } : {}), ...(typeof r.note === 'string' && r.note ? { note: r.note } : {}),
      ...(typeof r.viewers === 'string' && r.viewers ? { viewers: r.viewers } : {}), ...(typeof r.verified === 'string' && r.verified ? { verified: r.verified } : {}), ...(unknownLen ? { unknownLen: true } : {}) });
  }
  if (!clips.length) return { clips, skipped, error: 'hearings_wall.json has no playable clips yet. Run tools/hearings-wall/resolve.py (see tools/hearings-wall/README.md), then put hearings_wall.json in public/ and rebuild.' };
  return { clips, skipped, error: null };
}

const SAVED_MAX_AGE_DAYS = 30;

/** NEWS DESK: the server feed first (new clips + verified live channels), then the saved clip file. The saved clips that are still
 *  recent are merged in; if the feed is down the saved list is shown on its own with a plain notice saying why. */
export async function loadHearings(): Promise<HearingsLoad> {
  const base = import.meta.env.BASE_URL;
  let saved: HearingsLoad;
  try {
    const res = await fetch(`${base}hearings_wall.json`, { cache: 'no-cache' });
    saved = res.ok ? parseHearingsJson(await res.text()) : { clips: [], skipped: 0, error: `hearings_wall.json not found (HTTP ${res.status}). Put it in public/ and rebuild.` };
  } catch (e) { saved = { clips: [], skipped: 0, error: `Could not load hearings_wall.json: ${e instanceof Error ? e.message : String(e)}` }; }
  let feedProblem = '';
  try {
    const res = await fetch(`${base}api/news-desk`, { cache: 'no-cache' });
    const text = await res.text();
    let j: unknown = null; try { j = JSON.parse(text); } catch { /* not JSON: the server returned a web page */ }
    const o = j as { ok?: boolean; clips?: unknown; offline?: Array<{ channel: string; reason: string }>; reason?: string } | null;
    if (!res.ok || !o || o.ok !== true || !Array.isArray(o.clips)) feedProblem = o?.reason ?? (res.ok ? 'the server answered with something that is not the news feed' : `HTTP ${res.status}`);
    else {
      const feed = parseHearingsJson(JSON.stringify(o.clips));
      const seen = new Set(feed.clips.map((c) => c.id));
      const cutoff = Date.now() - SAVED_MAX_AGE_DAYS * 86_400_000;
      const keep = saved.clips.filter((c) => !seen.has(c.id) && (!c.published || Date.parse(c.published) >= cutoff)).map((c) => ({ ...c, section: 'hearing' as const, region: 'US' as const }));
      const clips = [...feed.clips, ...keep];
      if (clips.length) return { clips, skipped: feed.skipped + saved.skipped, error: null, notice: null, offline: o.offline ?? [] };
      feedProblem = 'the feed was empty';
    }
  } catch (e) { feedProblem = e instanceof Error ? e.message : String(e); }
  if (saved.error) return { ...saved, error: `${saved.error} (Live feed also unavailable: ${feedProblem}.)` };
  return { ...saved, clips: saved.clips.map((c) => ({ ...c, section: 'hearing' as const, region: 'US' as const })), notice: `Live news feed unavailable (${feedProblem}). Showing the saved hearing clips only.` };
}
