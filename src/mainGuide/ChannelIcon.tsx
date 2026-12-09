/* Channel icon for Main Guide View and the Discover mini guide.
 * Order: channel logo -> AJN show art (Alex / War Room / AJN only) -> the channel's own program thumbnail -> group glyph -> initials.
 * A picture that fails to load drops silently to the next choice, so there are never blank squares. */
import { useEffect, useMemo, useState } from 'react';
import type { ScheduleChannel } from '../types';
import { safeLogoUrl } from '../components/ChannelLogo';
import { ajnArtFor } from '../utils/ajnArt';

const GLYPHS: [RegExp, string][] = [
  [/news/i, '📰'], [/movie|film|cinema/i, '🎬'], [/doc|science|history|nature/i, '🔭'], [/music|radio|audio|podcast/i, '🎧'],
  [/western/i, '🤠'], [/comed|sitcom/i, '😄'], [/kids|cartoon|anim/i, '🧸'], [/sport/i, '🏟'], [/british|uk\b/i, '🇬🇧'],
];
export function glyphFor(channel: ScheduleChannel): string | null {
  const text = `${channel.group ?? ''} ${channel.name}`;
  for (const [re, g] of GLYPHS) if (re.test(text)) return g;
  return null;
}

/** Ordered, de-duplicated list of picture URLs to try for a channel. Pure, so it can be tested. */
export function iconCandidates(channel: ScheduleChannel): string[] {
  const out: string[] = [];
  const add = (u: string | null | undefined) => { const s = safeLogoUrl(u); if (s && !out.includes(s)) out.push(s); };
  add(channel.logo);
  const first = channel.programs[0];
  add(ajnArtFor({ show: `${channel.name} ${first?.title ?? ''}`, mediaType: channel.mediaType, onlyAjn: true }));
  for (const p of channel.programs.slice(0, 6)) {
    const t = (p.metadata as { thumbnailUrl?: string } | undefined)?.thumbnailUrl;
    if (t) { add(t); break; }
  }
  return out;
}

export function ChannelIcon({ channel, initials, className }: { channel: ScheduleChannel; initials: string; className?: string }) {
  const urls = useMemo(() => iconCandidates(channel), [channel]);
  const [idx, setIdx] = useState(0);
  useEffect(() => { setIdx(0); }, [urls]);
  const src = urls[idx];
  if (src) return <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" className={className} onError={() => setIdx((i) => i + 1)} />;
  const g = glyphFor(channel);
  return <>{g ?? initials}</>;
}
