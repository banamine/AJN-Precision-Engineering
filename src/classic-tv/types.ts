/** Classic TV (TC Classics). Made offline by tools/classic-tv/resolve.py into public/tc_classics.json: shows -> seasons -> episodes. */
export interface TcEpisode {
  id: string;            // = the YouTube video id (unique across the whole list)
  vid: string;
  title: string;
  dur: number;           // seconds; 0 = YouTube did not say
  showId: string;
  showTitle: string;
  season: number | null; // null = the playlist had no season number
  seasonLabel: string;   // "Season 2" or "Episodes"
  n: number;             // 1-based position inside its season
  seasonSize: number;
}
export interface TcSeason { key: string; label: string; season: number | null; episodes: TcEpisode[] }
export interface TcShow { id: string; title: string; source: string; seasons: TcSeason[]; episodes: TcEpisode[] }
export interface TcLoad { shows: TcShow[]; skipped: number; built: string | null; error: string | null; notes?: string[] }   // notes = a list that could not be loaded (the rest still plays)
