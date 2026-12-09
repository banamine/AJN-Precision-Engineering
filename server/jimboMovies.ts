import data from '../src/data/jimboMovies.json';
import type { Program, ScheduleChannel } from '../src/types';
import type { IndexRecord } from './libraryIndex';
import { layoutRotatingDailySchedule } from './dailyRotation';
import { normalizeAssetIdentity, normalizeSourceIdentity } from '../src/utils/epgIdentity';
import type { JimboMovie } from '../src/movies/jimboMovieNotes';

/** Classic movie channels from @jimbo_s_filmcans. Every genre belongs to exactly one channel. */
export const JIMBO_CHANNELS: ReadonlyArray<{ id: string; name: string; genres: readonly string[] }> = [
  { id: 'jimbo-comedy', name: 'AJN Comedy Films', genres: ['Comedy', 'Family and Animation'] },
  { id: 'jimbo-crime', name: 'AJN Crime & Thriller Films', genres: ['Crime, Mystery and Thriller'] },
  { id: 'jimbo-drama', name: 'AJN Drama & Romance Films', genres: ['Drama and Romance'] },
  { id: 'jimbo-western', name: 'AJN Western Films', genres: ['Western'] },
  { id: 'jimbo-musical', name: 'AJN Musical Films', genres: ['Musical'] },
  { id: 'jimbo-war', name: 'AJN War Films', genres: ['War'] },
  { id: 'jimbo-adventure', name: 'AJN Sci-Fi, Adventure & Horror Films', genres: ['Sci-Fi, Fantasy and Adventure', 'Action', 'Horror'] },
];
const channelFor = (m: JimboMovie) => {
  const channel = JIMBO_CHANNELS.find((c) => c.genres.includes(m.genre));
  if (!channel) throw new Error(`No channel for genre "${m.genre}" (${m.identifier})`);
  return channel.id;
};
const GUIDE_ID = 'movies-classics-vault';
const ITEMS = (data as unknown as { items: JimboMovie[] }).items;
const programId = (m: JimboMovie) => `jimbo:${m.identifier}`;

export function jimboMovieChannels(now: Date): ScheduleChannel[] {
  return JIMBO_CHANNELS.map((channel): ScheduleChannel => {
    const programs: Program[] = ITEMS.filter((m) => channel.genres.includes(m.genre) && !m.inGuide).map((m) => ({
      id: programId(m), guideId: GUIDE_ID, channelId: channel.id,
      title: m.title, description: m.description, mediaType: 'video',
      archivePath: m.archivePath, mediaUrl: m.archivePath,
      assetId: normalizeAssetIdentity({ externalId: programId(m), programId: programId(m), mediaUrl: m.archivePath }),
      sourceId: normalizeSourceIdentity({ channelId: channel.id, url: `/download/${m.identifier}/`, protocol: 'direct_archive' }),
      sourceClass: 'archive_org', isArchivedSource: true, startTime: 0, endTime: 0,
      metadata: { archiveIdentifier: m.identifier, durationSeconds: m.durationSeconds, year: m.year ?? undefined, countryBadge: m.badge || undefined },
    } as Program));
    return {
      id: channel.id, guideId: GUIDE_ID, name: channel.name, mediaType: 'video', group: 'Movies',
      programs: layoutRotatingDailySchedule(programs, 100, now), rotationTitleCount: programs.length, sourceStatus: 'snapshot',
    };
  });
}

/** Every title is searchable, not only today's. Films already in the guide point at the guide's copy. */
export function jimboLibraryRecords(): IndexRecord[] {
  return ITEMS.map((m): IndexRecord => ({
    id: programId(m), identifier: m.inGuide ? m.archivePath.split('/')[2] : m.identifier,
    title: m.title, description: m.description || `${m.genre} film`,
    categoryIds: ['movie-vault'], mediaType: 'video',
    year: m.year ?? undefined, decade: m.year ? Math.floor(m.year / 10) * 10 : undefined,
    path: m.archivePath, file: m.file ?? '', format: 'MPEG4',
    dur: m.durationSeconds, durSrc: 'metadata', durEst: false, availability: 'unverified',
    foundBy: 'jimbo_s_filmcans manifest', why: `${m.genre} film`, indexedAt: '2026-12-08T00:00:00.000Z',
    searchTerms: [m.genre, m.badge].filter(Boolean),
    ...(m.inGuide ? {} : { channelId: channelFor(m), guideId: GUIDE_ID, programId: programId(m) }),
  }));
}
