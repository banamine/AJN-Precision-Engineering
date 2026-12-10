/* WALLS: the stations that share the one WALLS page. Each station keeps its own destination id, so old links (#music-wall, #classic-tv?show=...)
 * and saved "last page" values keep working. */
import type { Destination } from '../types';

export const WALL_STATIONS = [
  { id: 'music-wall', label: 'MUSIC', title: 'Music Wall' },
  { id: 'hearings', label: 'NEWS', title: 'News Desk' },
  { id: 'classic-tv', label: 'CLASSIC TV', title: 'Classic TV' },
  { id: 'retro-tv', label: 'RETRO TV', title: 'Retro TV' },
  { id: 'british-tv', label: 'BRITISH TV', title: 'British TV' },
  { id: 'canadian-tv', label: 'CANADIAN TV', title: 'Canadian TV' },
  { id: 'tucker-tv', label: 'PODCASTERS', title: 'Podcasters' },
] as const satisfies ReadonlyArray<{ id: Destination; label: string; title: string }>;
export type WallStationId = typeof WALL_STATIONS[number]['id'];

export const isWallStation = (d: string): d is WallStationId => WALL_STATIONS.some((s) => s.id === d);

const KEY = 'ajn.walls.last';
/** the station last used in this browser (default: Music) */
export function lastWallStation(): WallStationId {
  try { const v = localStorage.getItem(KEY); if (v && isWallStation(v)) return v; } catch { /* storage blocked */ }
  return 'music-wall';
}
export function rememberWallStation(id: WallStationId): void { try { localStorage.setItem(KEY, id); } catch { /* storage blocked */ } }
