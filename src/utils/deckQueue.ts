/* Upcoming-track list for songs played from the Music deck pools (genre pools, DJ Lucas pools).
 * Why: PlayerView finds "what plays next" and fills Up Next by asking the server for the song's channel (/api/schedule?channel=<channelId>).
 * Pool songs have no server channel, so both came back empty and, when the deck was not on screen to steer, the player wandered off to an unrelated
 * library video. The schedule controller publishes the real upcoming order here; PlayerView reads it when the playing song is in it.
 * Module-level on purpose: it must outlive the deck component (the listener can leave the Radio page while a song plays). */
import type { SchedTrack } from './roundRobinSchedule';

export interface DeckProgram {
  id: string; title: string; description: string; mediaType: 'audio'; channelId: string; guideId: string; archivePath: string; mediaUrl: string;
}
export const DECK_QUEUE_MAX = 60;
let queue: DeckProgram[] = [];

export const toDeckProgram = (t: SchedTrack): DeckProgram =>
  ({ id: t.programId, title: t.title, description: t.subtitle, mediaType: 'audio', channelId: t.channelId, guideId: t.guideId, archivePath: t.src, mediaUrl: t.src });

/** Replace the list: the playing track first, then what comes after it (at most DECK_QUEUE_MAX). */
export function publishDeckQueue(tracks: readonly SchedTrack[]): void { queue = tracks.slice(0, DECK_QUEUE_MAX).map(toDeckProgram); }

/** The published list when `programId` is in it, otherwise null (so every other kind of playback behaves exactly as before). */
export function deckQueueFor(programId: string | undefined): DeckProgram[] | null {
  return programId && queue.some((p) => p.id === programId) ? queue : null;
}

/** The neighbour of `programId` in the published list for the dock's Prev / Next. Next: the following song (wraps). Prev: null (the list only knows what comes next; the dock restarts the song). */
export function deckStep(programId: string | undefined, dir: 1 | -1): DeckProgram | null {
  const list = deckQueueFor(programId);
  if (!list || dir !== 1) return null;
  const i = list.findIndex((p) => p.id === programId);
  return list[(i + 1) % list.length] ?? null;
}
