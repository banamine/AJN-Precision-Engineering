export interface WallPick { vid: string; title?: string; dur?: number | null; score?: number; embed_verified?: boolean }
export interface WallTrack { id: string; genre: string; artist: string; title: string; picks: WallPick[] }
export type PlayMode = 'shuffle' | 'order';
export interface WallLoad { tracks: WallTrack[]; skipped: number; error: string | null }
