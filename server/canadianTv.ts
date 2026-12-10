import manifest from '../src/data/canadianTvManifest.json';
import type { ScheduleChannel } from '../src/types';
import { layoutRotatingDailySchedule } from './dailyRotation';
import { buildOldBritishTvChannels, type OldBritishTvManifest } from '../src/services/producers/oldBritishTvProducer';

export const CANADIAN_GUIDE_ID = 'canadian-cinema';

/** Canadian channels from the verified manifest (real Archive files and runtimes, built by tools/build_canadian_manifest.py).
 *  Same mapping as the British guide, re-labelled to the Canadian guide; same deterministic daily rotation. */
export function canadianTvChannels(now: Date): ScheduleChannel[] {
  return buildOldBritishTvChannels(manifest as unknown as OldBritishTvManifest).map((channel) => ({
    ...channel, guideId: CANADIAN_GUIDE_ID, group: 'Canadian Cinema',
    programs: layoutRotatingDailySchedule(
      channel.programs.map((p) => ({ ...p, guideId: CANADIAN_GUIDE_ID })), 30, now),
  }));
}
