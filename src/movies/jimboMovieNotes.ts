export interface JimboMovie {
  identifier: string; title: string; year: number | null; genre: string; badge: string; description: string;
  inGuide: boolean; file?: string; archivePath: string; durationSeconds: number;
}

/** What the notes panel needs; both films and TV programmes carry it. */
export type JimboNotes = Pick<JimboMovie, 'archivePath' | 'description' | 'badge'>;

let cache: Promise<Map<string, JimboNotes>> | null = null;
/** The film list is only downloaded when a video is opened, to keep the first page load small. */
function byPath(): Promise<Map<string, JimboNotes>> {
  cache ??= Promise.all([import('../data/jimboMovies.json'), import('../data/jimboTvManifest.json')])
    .then((mods) => new Map(mods.flatMap((mod) => (mod.default as unknown as { items: JimboNotes[] }).items).map((m) => [m.archivePath, m])))
    .catch((error) => { cache = null; throw error; });
  return cache;
}

/** The film behind whatever the player was given (a /download path or a proxy URL carrying it). */
export async function findJimboMovie(mediaRef: string | undefined | null): Promise<JimboNotes | undefined> {
  if (!mediaRef?.includes('/download/') && !mediaRef?.includes('?path=')) return undefined;
  let path = mediaRef;
  const query = mediaRef.split('?path=')[1];
  if (query) { try { path = decodeURIComponent(query.split('&')[0]); } catch { return undefined; } }
  return (await byPath()).get(path);
}
