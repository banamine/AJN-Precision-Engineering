/** Retro TV. public/retro_tv.json (made by tools/retro-tv/from_csv.py): decade -> channel (one kind of programme) -> clips by year. */
export const DECADES = ['1950s', '1960s', '1970s', '1980s', '1990s', '2000s', '2010s'] as const;
export type DecadeId = typeof DECADES[number];
/** 'mix' = every kind of the decade shuffled together (channel 1). The rest are the list's own categories. */
export const KINDS = ['mix', 'drama', 'comedy', 'gameshows', 'talkshows', 'soaps', 'kids', 'cartoons', 'music', 'commercials', 'news', 'sports', 'trailers', 'movies', 'specials', 'other'] as const;
export type KindId = typeof KINDS[number];
export const KIND_LABEL: Record<KindId, string> = { mix: 'Everything', drama: 'Drama', comedy: 'Comedy', gameshows: 'Game shows', talkshows: 'Talk shows', soaps: 'Soaps', kids: 'Kids', cartoons: 'Cartoons', music: 'Music', commercials: 'Commercials', news: 'News', sports: 'Sports', trailers: 'Trailers', movies: 'Movies', specials: 'Specials', other: 'Other' };
export interface RetroClip { vid: string; title: string; dur: number; year: number | null }
export interface RetroChannel { id: string; decade: DecadeId; kind: KindId; name: string; clips: RetroClip[] }
export interface RetroDecade { id: DecadeId; channels: RetroChannel[] }
export interface RetroLoad { decades: RetroDecade[]; skipped: number; built: string | null; error: string | null }
