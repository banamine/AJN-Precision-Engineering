/* A slim row of chips that opens a station on the WALLS page directly. Same strip in Main Guide View and the Discover mini guide. */
import type { Destination } from '../types';
import { WALL_STATIONS, rememberWallStation, type WallStationId } from '../walls/stations';

/** Which wall carries the same shows as a guide or channel (used for the per-row "Watch on wall" link). */
export function wallForChannel(guideId: string, channelName: string): WallStationId | null {
  if (guideId === 'old-british-tv') return 'british-tv';
  if (guideId === 'classic-tv') return 'classic-tv';
  if (guideId === 'canadian-cinema') return 'canadian-tv';
  if (/retro/i.test(channelName)) return 'retro-tv';
  if (/canad/i.test(channelName)) return 'canadian-tv';
  return null;
}

export function openWall(id: WallStationId, onNavigate: (d: Destination) => void): void {
  rememberWallStation(id);
  onNavigate(id);
}

export function WallsStrip({ onNavigate, className = '' }: { onNavigate: (d: Destination) => void; className?: string }) {
  return (
    <nav className={`flex items-center gap-2 rounded-xl border border-[#3a3f55] bg-[#141827] px-2 py-1.5 ${className}`} aria-label="Walls" data-testid="walls-strip">
      <span className="shrink-0 font-serif text-sm font-bold text-[#f3c15a]">Walls</span>
      <div className="flex min-w-0 gap-1.5 overflow-x-auto [scrollbar-width:none]">
        {WALL_STATIONS.map((s) => (
          <button key={s.id} type="button" title={`Open ${s.title} on the Walls page`} onClick={() => openWall(s.id, onNavigate)}
            className="min-h-[36px] shrink-0 whitespace-nowrap rounded-full border border-[#3a3f55] bg-[#1b2136] px-3 text-xs font-bold tracking-wide text-[#b4bcd0] hover:border-[#f3c15a] hover:text-[#f3c15a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#f3c15a]">{s.label}</button>
        ))}
      </div>
    </nav>
  );
}
