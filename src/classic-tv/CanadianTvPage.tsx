/* CANADIAN: the Classic TV page on its own list (public/canadian_tv.json). Same barn doors, drawer and shield; own remembered place. */
import ClassicTvPage, { CANADIAN_VARIANT } from './ClassicTvPage';

export default function CanadianTvPage({ stopExistingPlayback }: { stopExistingPlayback?: () => void }) {
  return <ClassicTvPage stopExistingPlayback={stopExistingPlayback} variant={CANADIAN_VARIANT} />;
}
