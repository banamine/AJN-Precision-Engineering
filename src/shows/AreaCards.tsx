/* A compact row of cards at the top of Shows: one per viewing area, with real counts read from each area's own data file.
 * A count that cannot be read is left out (never a made-up number). Each card is a plain page link. */
import { useEffect, useState } from 'react';
import { loadTcClassics } from '../classic-tv/data';
import { loadHearings } from '../hearings-wall/data';
import { loadWall } from '../music-wall/data';

interface Counts { classic: string; hearings: string; music: string }
const NONE: Counts = { classic: '', hearings: '', music: '' };

export default function AreaCards() {
  const [c, setC] = useState<Counts>(NONE);
  useEffect(() => {
    let on = true;
    const set = (k: keyof Counts, v: string) => { if (on && v) setC((o) => ({ ...o, [k]: v })); };
    loadTcClassics().then((w) => { if (!w.error && w.shows.length) set('classic', `${w.shows.length} shows · ${w.shows.reduce((n, s) => n + s.episodes.length, 0).toLocaleString()} episodes`); }).catch(() => {});
    loadHearings().then((w) => { if (!w.error && w.clips.length) set('hearings', `${w.clips.length.toLocaleString()} clips`); }).catch(() => {});
    loadWall().then((w) => { if (!w.error && w.tracks.length) set('music', `${w.tracks.length.toLocaleString()} songs`); }).catch(() => {});
    return () => { on = false; };
  }, []);
  const cards: Array<{ href: string; name: string; what: string; count: string }> = [
    { href: '#classic-tv', name: 'CLASSIC TV', what: 'Classic TV, cult shows and documentaries on YouTube', count: c.classic },
    { href: '#hearings', name: 'HEARINGS', what: 'Capitol Hill hearing clips', count: c.hearings },
    { href: '#music-wall', name: 'MUSIC WALL', what: 'Music videos behind the doors', count: c.music },
    { href: '#on-air', name: 'ON AIR', what: 'Podcasts and music, around the clock', count: '' },
  ];
  return (
    <section aria-label="Other viewing areas" className="mb-4" data-testid="shows-area-cards">
      <h2 className="text-xs uppercase tracking-wide text-neutral-400 mb-2">More to watch</h2>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {cards.map((a) => (
          <a key={a.href} href={a.href} className="rounded-md border border-neutral-700 bg-neutral-900 px-3 py-2 hover:bg-neutral-800">
            <span className="block text-sm font-semibold text-neutral-100">{a.name}</span>
            <span className="block truncate text-xs text-neutral-400">{a.what}</span>
            {a.count && <span className="block text-xs text-neutral-500">{a.count}</span>}
          </a>
        ))}
      </div>
    </section>
  );
}
