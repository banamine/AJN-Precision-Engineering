/* WALLS. One page for the Music Wall, Hearings, Classic TV and Retro TV. A row of cockpit keys across the top picks the station.
 * Only the chosen station is mounted, so only one pair of YouTube players exists; switching stops the old one (players are destroyed)
 * and the new station opens on its own Start screen (the tap also satisfies the browser's rule for sound). */
import { lazy, Suspense, useEffect } from 'react';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { rememberWallStation, WALL_STATIONS, type WallStationId } from './stations';

const MusicWallPage = lazy(() => import('../music-wall/MusicWallPage'));
const HearingsWallPage = lazy(() => import('../hearings-wall/HearingsWallPage'));
const ClassicTvPage = lazy(() => import('../classic-tv/ClassicTvPage'));
const RetroTvPage = lazy(() => import('../retro-tv/RetroTvPage'));
const BritishTvPage = lazy(() => import('../classic-tv/BritishTvPage'));
const CanadianTvPage = lazy(() => import('../classic-tv/CanadianTvPage'));
const TuckerTvPage = lazy(() => import('../classic-tv/TuckerTvPage'));
type StationProps = { stopExistingPlayback?: () => void };
const PAGES: Record<WallStationId, React.LazyExoticComponent<(p: StationProps) => React.ReactElement | null>> = {
  'music-wall': MusicWallPage, hearings: HearingsWallPage, 'classic-tv': ClassicTvPage, 'retro-tv': RetroTvPage, 'british-tv': BritishTvPage, 'canadian-tv': CanadianTvPage, 'tucker-tv': TuckerTvPage,
};

export default function WallsPage({ station, onStation, stopExistingPlayback }: { station: WallStationId; onStation: (id: WallStationId) => void; stopExistingPlayback?: () => void }) {
  useEffect(() => { rememberWallStation(station); }, [station]);
  useEffect(() => {   // keys 1 to 5 pick a station (not while typing, not with Ctrl/Alt/Meta)
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const t = e.target as HTMLElement | null; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const s = /^[1-7]$/.test(e.key) ? WALL_STATIONS[Number(e.key) - 1] : undefined;
      if (s && s.id !== station) onStation(s.id);
    };
    document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key);
  }, [station, onStation]);
  const cur = WALL_STATIONS.find((s) => s.id === station) ?? WALL_STATIONS[0];
  const Page = PAGES[cur.id];
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="walls-page">
      <nav aria-label="Wall stations" className="-mx-1 flex min-w-0 gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist">
        {WALL_STATIONS.map((s, i) => (
          <button key={s.id} type="button" role="tab" aria-selected={s.id === station} data-testid={`wall-key-${s.id}`} title={`${s.title} (key ${i + 1})`}
            onClick={() => { if (s.id !== station) onStation(s.id); }}
            ref={s.id === station ? (el) => { el?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } : undefined}
            className={`ck-key ck-key--sm shrink-0${s.id === station ? ' is-latched' : ''}`}>{s.label}</button>
        ))}
      </nav>
      <ErrorBoundary key={cur.id} label={cur.title}>
        <Suspense fallback={<p role="status" className="text-sm text-neutral-400">Loading {cur.title}…</p>}><Page stopExistingPlayback={stopExistingPlayback} /></Suspense>
      </ErrorBoundary>
    </div>
  );
}
