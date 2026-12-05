/** One hearing clip. Made offline by tools/hearings-wall/resolve.py into public/hearings_wall.json. */
export interface HearingClip {
  id: string;            // = the YouTube video id (unique)
  vid: string;
  title: string;
  outlet: string;        // canonical outlet name (CNN, CBS News, ...) or the channel name
  published: string | null;   // ISO date (YYYY-MM-DD or full ISO), null when YouTube did not say
  dur: number;           // seconds; 0 only for live streams
  short: boolean;        // a YouTube Short
  live: boolean;         // a live stream: listed last, does not advance by itself
}
export type PlayMode = 'shuffle' | 'newest';
export type LengthFilter = 'all' | 'shorts' | 'clips';
export interface HearingsLoad { clips: HearingClip[]; skipped: number; error: string | null }
