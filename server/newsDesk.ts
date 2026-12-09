/* NEWS DESK feed: GET /api/news-desk
 * - Clips: each outlet's public YouTube feed (videos.xml), last 30 days, newest first. No API key, nothing secret.
 * - Live now: the verified live list in server/newsDeskChannels.json. Every refresh, each video id is re-checked with YouTube oEmbed
 *   (exists and may be embedded). A dead id falls back to the same channel's newest "LIVE" feed entry (checked the same way);
 *   if that fails too the channel is reported under `offline` and is NOT shown as live.
 * - Honest limits: feeds carry no length, so clips have dur 0 + unknownLen and "LIVE:" titles (old streams) are left out of Clips;
 *   oEmbed cannot say whether a stream is on air at this second, so `verified` is the date of the last live check, not a promise.
 * Results are cached 10 minutes. Only youtube.com hosts are ever fetched and every id is validated first. */
import type { Express } from 'express';
import desk from './newsDeskChannels.json';

const VID = /^[A-Za-z0-9_-]{11}$/;
const CHAN = /^UC[A-Za-z0-9_-]{22}$/;
const TTL_MS = 10 * 60 * 1000;
const DAYS = 30;
const PER_OUTLET = 25;
const FEED_MAX_BYTES = 512 * 1024;
const TIMEOUT_MS = 6000;
const CONCURRENCY = 4;
const HEARING_RE = /\b(hearings?|senate|house (?:committee|republicans|democrats|oversight|judiciary)|committee|testif\w+|testimony|subpoena\w*|markup|confirmation|lawmakers|congress\w*|questioned|grills?)\b/i;
const OLD_LIVE_RE = /(^|[\s:|\]\[(-])(live|livestream|live stream|watch live|streaming now|24\/7)([\s:|)\]!-]|$)/i;

export interface DeskClip {
  vid: string; title: string; outlet: string; published: string | null; dur: number; short: boolean; live: boolean;
  unknownLen?: boolean; section: 'live' | 'hearing' | 'clip'; region: 'US' | 'CA'; tier?: string; note?: string | null; viewers?: string | null; verified?: string;
}
export interface DeskResponse { ok: true; generatedAt: string; clips: DeskClip[]; offline: Array<{ channel: string; reason: string }>; errors: Array<{ outlet: string; reason: string }> }

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;
let cache: { at: number; value: DeskResponse } | null = null;
let inflight: Promise<DeskResponse> | null = null;

const decode = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, b: string) => {
  const l = b.toLowerCase();
  if (l === 'amp') return '&'; if (l === 'lt') return '<'; if (l === 'gt') return '>'; if (l === 'quot') return '"'; if (l === 'apos') return "'";
  const n = l.startsWith('#x') ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10);
  return Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
});

export interface FeedEntry { vid: string; title: string; published: string | null; short: boolean }
export function parseFeed(xml: string): FeedEntry[] {
  const out: FeedEntry[] = [];
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1];
    const vid = /<yt:videoId>([^<]+)<\/yt:videoId>/.exec(e)?.[1]?.trim() ?? '';
    const title = decode(/<title>([\s\S]*?)<\/title>/.exec(e)?.[1]?.trim() ?? '');
    const published = /<published>([^<]+)<\/published>/.exec(e)?.[1]?.trim() ?? null;
    const href = /<link[^>]*rel="alternate"[^>]*href="([^"]+)"/.exec(e)?.[1] ?? '';
    if (VID.test(vid) && title) out.push({ vid, title, published, short: /\/shorts\//.test(href) });
  }
  return out;
}

async function getText(f: Fetch, url: string, max: number): Promise<{ status: number; text: string }> {
  const res = await f(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'user-agent': 'Mozilla/5.0 (AJN news desk)', 'accept-language': 'en' } });
  const text = (await res.text()).slice(0, max);
  return { status: res.status, text };
}
const feedUrl = (channelId: string) => `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;

/** oEmbed: 200 = the video exists and can be embedded; 401/403/404 = it cannot. Anything else is "unknown" (null) so a hiccup never hides a channel. */
async function embedOk(f: Fetch, vid: string): Promise<{ ok: boolean | null; title?: string }> {
  try {
    const r = await getText(f, `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${vid}`)}&format=json`, 8192);
    if (r.status === 200) { try { return { ok: true, title: String(JSON.parse(r.text).title ?? '') }; } catch { return { ok: null }; } }
    if (r.status === 401 || r.status === 403 || r.status === 404) return { ok: false };
    return { ok: null };
  } catch { return { ok: null }; }
}

async function pool<T, R>(items: T[], fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

export async function buildDesk(f: Fetch = fetch as Fetch, now = Date.now()): Promise<DeskResponse> {
  const clips: DeskClip[] = []; const offline: DeskResponse['offline'] = []; const errors: DeskResponse['errors'] = [];
  const cutoff = now - DAYS * 86_400_000;
  const seen = new Set<string>();

  await pool(desk.clipOutlets.filter((o) => CHAN.test(o.channelId)), async (o) => {
    try {
      const r = await getText(f, feedUrl(o.channelId), FEED_MAX_BYTES);
      if (r.status !== 200) { errors.push({ outlet: o.name, reason: `feed HTTP ${r.status}` }); return; }
      let kept = 0;
      for (const e of parseFeed(r.text)) {
        const t = e.published ? Date.parse(e.published) : NaN;
        if (!Number.isFinite(t) || t < cutoff || OLD_LIVE_RE.test(e.title) || seen.has(e.vid) || kept >= PER_OUTLET) continue;
        seen.add(e.vid); kept++;
        clips.push({ vid: e.vid, title: e.title, outlet: o.name, published: e.published, dur: 0, short: e.short, live: false, unknownLen: true, section: HEARING_RE.test(e.title) ? 'hearing' : 'clip', region: o.region === 'CA' ? 'CA' : 'US' });
      }
      if (!kept) errors.push({ outlet: o.name, reason: 'no uploads in the last 30 days' });
    } catch (err) { errors.push({ outlet: o.name, reason: err instanceof Error ? err.message : 'feed failed' }); }
  });

  await pool(desk.live, async (l) => {
    if (!VID.test(l.videoId) || !CHAN.test(l.channelId)) { offline.push({ channel: l.channel, reason: 'bad id in newsDeskChannels.json' }); return; }
    let vid = l.videoId; let title = l.title;
    let chk = await embedOk(f, vid);
    if (chk.ok === false) {
      // the stream restarted under a new id: look for the channel's newest "LIVE" feed entry and check it the same way
      vid = ''; chk = { ok: false };
      try {
        const r = await getText(f, feedUrl(l.channelId), FEED_MAX_BYTES);
        const cand = parseFeed(r.text).find((e) => OLD_LIVE_RE.test(e.title));
        if (cand && (await embedOk(f, cand.vid)).ok === true) { vid = cand.vid; title = cand.title; chk = { ok: true }; }
      } catch { /* leave offline */ }
    }
    if (!vid || chk.ok === false) { offline.push({ channel: l.channel, reason: 'stream id no longer plays and no newer live entry was found' }); return; }
    if (chk.ok === true && chk.title) title = chk.title;
    if (seen.has(vid)) return; seen.add(vid);
    clips.push({ vid, title, outlet: l.channel, published: null, dur: 0, short: false, live: true, section: 'live', region: l.region === 'CA' ? 'CA' : 'US', tier: l.tier, note: l.note ?? null, viewers: l.viewers ?? null, verified: l.verified });
  });

  clips.sort((a, b) => Number(a.live) - Number(b.live) || (Date.parse(b.published ?? '') || 0) - (Date.parse(a.published ?? '') || 0));
  return { ok: true, generatedAt: new Date(now).toISOString(), clips, offline, errors };
}

export function registerNewsDesk(app: Express, f: Fetch = fetch as Fetch): void {
  app.get('/api/news-desk', async (_req, res) => {
    res.set('Cache-Control', 'public, max-age=300');
    if (cache && Date.now() - cache.at < TTL_MS) { res.json(cache.value); return; }
    try {
      inflight ??= buildDesk(f).finally(() => { inflight = null; });
      const value = await inflight;
      // never cache an empty result as success: a total outage must be retried on the next request
      if (value.clips.length) cache = { at: Date.now(), value };
      res.json(value);
    } catch (err) {
      res.status(502).json({ ok: false, reason: err instanceof Error ? err.message : 'news desk failed' });
    }
  });
}
