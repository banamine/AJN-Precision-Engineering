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
  section?: Section;     // NEWS DESK feed only: where the clip sits in the drawer (saved clips count as hearings)
  region?: Region;       // US or CA (feed only)
  tier?: string;         // live channels: National 24/7, Regional, Local station, ...
  note?: string | null;  // outlet note from the live list, e.g. Opinion-leaning
  viewers?: string | null; // viewer text from the last live check (not a live count)
  verified?: string;     // YYYY-MM-DD of the last live check
  unknownLen?: boolean;  // the feed gives no length: dur is 0 and unknown, not zero
}
export type Section = 'live' | 'hearing' | 'clip';
export type Region = 'US' | 'CA';
export type PlayMode = 'shuffle' | 'newest';
export type LengthFilter = 'all' | 'shorts' | 'clips';
export interface HearingsLoad { clips: HearingClip[]; skipped: number; error: string | null; notice?: string | null; offline?: Array<{ channel: string; reason: string }> }
