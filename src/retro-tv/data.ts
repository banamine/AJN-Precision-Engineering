import { DECADES, KINDS, KIND_LABEL, type DecadeId, type KindId, type RetroChannel, type RetroClip, type RetroDecade, type RetroLoad } from './types';

const VID = /^[A-Za-z0-9_-]{11}$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isDecade = (v: unknown): v is DecadeId => typeof v === 'string' && (DECADES as readonly string[]).includes(v);
const isKind = (v: unknown): v is KindId => typeof v === 'string' && v !== 'mix' && (KINDS as readonly string[]).includes(v);
const NO_LIST = 'retro_tv.json has no playable clips yet. Run tools/retro-tv/from_csv.py (see tools/retro-tv/README.md), then put retro_tv.json in public/ and rebuild.';

/** Parse the list. Never invents clips: bad rows are counted and dropped; one video id is used once across the file.
 *  A channel is {kind, years: {"1984": ["id", ...]}} (the list has a year per clip but no titles, so a clip is named "1984 · Music"). */
export function parseRetroJson(text: string): RetroLoad {
  const none = (error: string): RetroLoad => ({ decades: [], skipped: 0, built: null, error });
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return none('retro_tv.json is missing or is not valid JSON (the server may have returned a web page instead). Run tools/retro-tv/from_csv.py, then put retro_tv.json in public/.'); }
  if (!isObj(raw) || !Array.isArray(raw.decades)) return none('retro_tv.json must look like {"decades": [...]}. Re-run tools/retro-tv/from_csv.py.');
  const seen = new Set<string>(); let skipped = 0;
  const byDecade = new Map<DecadeId, Map<KindId, RetroChannel>>();
  for (const d of raw.decades) {
    if (!isObj(d) || !isDecade(d.id) || !Array.isArray(d.channels)) { skipped++; continue; }
    const kinds = byDecade.get(d.id) ?? new Map<KindId, RetroChannel>(); byDecade.set(d.id, kinds);
    for (const c of d.channels) {
      if (!isObj(c) || !isKind(c.kind) || !isObj(c.years)) { skipped++; continue; }
      const ch = kinds.get(c.kind) ?? { id: `${d.id}-${c.kind}`, decade: d.id, kind: c.kind, name: KIND_LABEL[c.kind], clips: [] };
      kinds.set(c.kind, ch);
      for (const [y, ids] of Object.entries(c.years)) {
        const year = /^\d{4}$/.test(y) ? Number(y) : null;
        if (!Array.isArray(ids)) { skipped++; continue; }
        for (const vid of ids) {
          if (typeof vid !== 'string' || !VID.test(vid) || seen.has(vid)) { skipped++; continue; }
          seen.add(vid);
          ch.clips.push({ vid, title: `${year ?? d.id} · ${KIND_LABEL[c.kind]}`, dur: 0, year });
        }
      }
    }
  }
  const decades: RetroDecade[] = [];
  for (const id of DECADES) {
    const kinds = byDecade.get(id); if (!kinds) continue;
    const real = (KINDS as readonly KindId[]).map((k) => kinds.get(k)).filter((c): c is RetroChannel => !!c && c.clips.length > 0);
    if (!real.length) continue;
    const all: RetroClip[] = real.flatMap((c) => c.clips);   // same clip objects: no copy of the data
    decades.push({ id, channels: [{ id: `${id}-mix`, decade: id, kind: 'mix', name: KIND_LABEL.mix, clips: all }, ...real] });
  }
  const built = typeof raw.built === 'string' ? raw.built : null;
  return decades.length ? { decades, skipped, built, error: null } : { decades, skipped, built, error: NO_LIST };
}

export async function loadRetroTv(): Promise<RetroLoad> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}retro_tv.json`, { cache: 'no-cache' });
    if (!res.ok) return { decades: [], skipped: 0, built: null, error: `retro_tv.json not found (HTTP ${res.status}). Put it in public/ and rebuild.` };
    return parseRetroJson(await res.text());
  } catch (e) {
    return { decades: [], skipped: 0, built: null, error: `Could not load retro_tv.json: ${e instanceof Error ? e.message : String(e)}` };
  }
}
