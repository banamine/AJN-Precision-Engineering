import type { ReactElement } from 'react';
import type { IconId, Kind } from './layout';

const svg = (d: ReactElement) => <svg className="fr-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>{d}</svg>;
export const ICONS: Record<IconId, ReactElement | null> = {
  none: null,
  guide: svg(<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M9 4v16" /></>),
  home: svg(<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />),
  back: svg(<><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>),
  audio: svg(<><path d="M11 5 6 9H2v6h4l5 4z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /></>),
  video: svg(<><rect x="2" y="5" width="15" height="14" rx="2" /><path d="m17 10 5-3v10l-5-3z" /></>),
  search: svg(<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>),
  menu: svg(<path d="M4 6h16M4 12h16M4 18h16" />),
  tv: svg(<><rect x="2" y="6" width="20" height="14" rx="2" /><path d="m8 2 4 4 4-4" /></>),
  star: svg(<polygon points="12 2 15 9 22 9.5 16.8 14 18.5 21 12 17.3 5.5 21 7.2 14 2 9.5 9 9" />),
  bolt: svg(<polygon points="13 2 3 14 12 14 11 22 21 10 12 10" />),
  expand: svg(<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />),
};
const mark = (d: ReactElement) => <svg className="fr-kind" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>{d}</svg>;
/** the tiny corner mark that tells the kind of a key: GO arrow, TUNE waves, CONTROL sliders, MENU lines */
export const KIND_MARKS: Record<Exclude<Kind, 'system'>, ReactElement> = {
  go: mark(<path d="M3 9 9 3M4 3h5v5" />),
  tune: mark(<><circle cx="3.5" cy="8.5" r="1.4" fill="currentColor" /><path d="M3.5 5a3.5 3.5 0 0 1 3.5 3.5M3.5 2.5A6 6 0 0 1 9.5 8.5" /></>),
  control: mark(<><path d="M2 4h8M2 8h8" /><circle cx="7.5" cy="4" r="1.2" fill="currentColor" /><circle cx="4.5" cy="8" r="1.2" fill="currentColor" /></>),
  menu: mark(<path d="M2 3.5h8M2 6h8M2 8.5h8" />),
};
