import jimboTv from '../src/data/jimboTvManifest.json';
import categories from '../src/data/oldBritishTvManifest.json';
import shows from '../src/data/britishShowsManifest.json';
import type { ScheduleChannel } from '../src/types';
import type { IndexRecord } from './libraryIndex';
import { layoutRotatingDailySchedule } from './dailyRotation';
import { buildOldBritishTvChannels, OLD_BRITISH_TV_GUIDE_ID, type OldBritishTvItem, type OldBritishTvManifest } from '../src/services/producers/oldBritishTvProducer';

const JIMBO = jimboTv as unknown as OldBritishTvManifest;
const PARTS = [categories as unknown as OldBritishTvManifest, shows as unknown as OldBritishTvManifest, JIMBO];

/** Category channels, then show channels, then the @jimbo_s_filmcans British and Australian channels. */
export function britishTvChannels(now: Date): ScheduleChannel[] {
  const channels = new Map(PARTS.flatMap((part) => part.channels).map((channel) => [channel.id, channel]));
  return buildOldBritishTvChannels({
    schema: PARTS[0].schema, source: PARTS[0].source,
    channels: [...channels.values()], items: PARTS.flatMap((part) => part.items),
  }).map((channel) => ({ ...channel, programs: layoutRotatingDailySchedule(channel.programs, 30, now) }));
}

/** Every @jimbo_s_filmcans TV file is searchable. Files without a channelId are search-only. */
export function jimboTvLibraryRecords(): IndexRecord[] {
  return (JIMBO.items as (OldBritishTvItem & { archivePath: string })[]).map((row): IndexRecord => ({
    id: row.id, identifier: row.identifier,
    title: row.title === row.series ? row.title : `${row.series} - ${row.title}`,
    description: row.description || row.series,
    categoryIds: ['classic-tv-channels'], mediaType: 'video',
    year: row.year ? Number(row.year) : undefined, decade: row.year ? Math.floor(Number(row.year) / 10) * 10 : undefined,
    path: row.archivePath, file: row.file, format: 'MPEG4',
    dur: row.durationSeconds, durSrc: 'metadata', durEst: false, availability: 'unverified',
    foundBy: 'jimbo_s_filmcans manifest', why: 'TV programme', indexedAt: '2026-12-08T00:00:00.000Z',
    searchTerms: [row.series, row.badge ?? ''].filter(Boolean),
    ...(row.channelId ? { channelId: row.channelId, guideId: OLD_BRITISH_TV_GUIDE_ID, programId: row.id } : {}),
  }));
}
