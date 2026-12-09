/* BRITISH TV: the Classic TV page on the British list (public/british_tv.json). Same barn doors, drawer and shield; own remembered place. */
import ClassicTvPage, { BRITISH_VARIANT } from './ClassicTvPage';

export default function BritishTvPage({ stopExistingPlayback }: { stopExistingPlayback?: () => void }) {
  return <ClassicTvPage stopExistingPlayback={stopExistingPlayback} variant={BRITISH_VARIANT} />;
}
