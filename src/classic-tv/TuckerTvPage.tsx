/* TUCKER: the Classic TV page on its own list (public/tucker_tv.json). Same barn doors, drawer and shield; own remembered place. */
import ClassicTvPage, { TUCKER_VARIANT } from './ClassicTvPage';

export default function TuckerTvPage({ stopExistingPlayback }: { stopExistingPlayback?: () => void }) {
  return <ClassicTvPage stopExistingPlayback={stopExistingPlayback} variant={TUCKER_VARIANT} />;
}
