/** Episode note for the player's "Now playing" card: the description the show's own feed gave for one podcast episode.
 *  Read from the server's in-memory podcast state; no outside request. Library back-catalog items and any text that
 *  would show the word "archive" return nothing (the app never shows that word). */
import type { Express } from 'express';
import { podcastStates, toPrograms, findEpisodeByUrl, ensurePodcastFeeds, isStarterCopy, type PodcastState, type PodcastEpisode } from './podcasts';

const ID_RE = /^pod-[a-z0-9-]{1,60}-[a-z0-9]{1,16}$/i;

export function episodeNote(id: unknown, states: PodcastState[]): string | null {
  if (typeof id !== 'string' || !ID_RE.test(id) || id.includes('-ia-')) return null;
  for (const st of states) {
    if (!id.startsWith(`pod-${st.source.id}-`)) continue;
    const p = toPrograms(st, 'audio-podcasts').find((x) => x.id === id);
    const text = String(p?.description ?? '').replace(/\s+/g, ' ').trim();
    if (!text || /archive/i.test(text)) return null;
    return text.slice(0, 400);
  }
  return null;
}

/** What the player shows for the playing episode. Only enclosure URLs from our own feeds are answered. */
export function episodeInfo(state: PodcastState, e: PodcastEpisode) {
  return { publishedAt: e.publishedAt, title: e.title, show: state.source.name, imageUrl: e.imageUrl ?? state.imageUrl ?? null,
    notes: e.notes ?? e.description, chapters: e.chapters ?? [], partial: isStarterCopy(state) };
}

export function registerEpisodeNoteRoute(app: Express): void {
  app.get('/api/podcast/episode-info', async (req, res) => {
    const url = typeof req.query.url === 'string' ? req.query.url : '';
    if (!/^https:\/\//i.test(url) || url.length > 2000) return res.status(400).json({ error: 'bad url' });
    let hit = await findEpisodeByUrl(url);
    if (hit && isStarterCopy(hit.state)) {   // a server that just woke: wait (bounded) for the full notes
      await Promise.race([ensurePodcastFeeds(), new Promise((r) => setTimeout(r, 8000))]);
      hit = (await findEpisodeByUrl(url)) ?? hit;
    }
    if (!hit) return res.status(404).json({ error: 'unknown episode' });
    const info = episodeInfo(hit.state, hit.episode);
    res.set('Cache-Control', info.partial ? 'no-store' : 'public, max-age=300');
    return res.json(info);
  });

  app.get('/api/podcast/episode-note', (req, res) => {
    const note = episodeNote(req.query.id, podcastStates());
    res.set('Cache-Control', 'public, max-age=300');
    if (!note) return res.status(404).json({ note: null });
    return res.json({ note });
  });
}
