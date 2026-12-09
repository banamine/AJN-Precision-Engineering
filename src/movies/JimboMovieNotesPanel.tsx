import { useEffect, useState } from 'react';
import { findJimboMovie, type JimboNotes } from './jimboMovieNotes';

export default function JimboMovieNotesPanel({ mediaRef }: { mediaRef?: string | null }) {
  const [movie, setMovie] = useState<JimboNotes | undefined>();
  useEffect(() => {
    let current = true;
    setMovie(undefined);
    findJimboMovie(mediaRef)
      .then((found) => { if (current) setMovie(found); })
      .catch((error) => console.error('[AJN movie notes] could not load', error));
    return () => { current = false; };
  }, [mediaRef]);
  if (!movie || (!movie.description && !movie.badge)) return null;
  return (
    <div data-testid="player-movie-notes" className="rounded-lg border border-neutral-800 bg-neutral-900/60 p-3 text-xs leading-relaxed text-neutral-300">
      {movie.badge && <span className="mr-2 rounded border border-neutral-600 px-1 text-[10px] uppercase text-neutral-200">{movie.badge}</span>}
      {movie.description}
    </div>
  );
}
