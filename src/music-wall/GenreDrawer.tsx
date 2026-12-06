// Compact genre picker: one trigger button; hover (mouse), click/tap or keyboard opens a drawer of cockpit keys.
import { useEffect, useId, useRef, useState } from 'react';

const SHORT: Record<string, string> = {
  'Deep House, Melodic House & Chillout': 'DEEP HOUSE',
  'Club, EDM, Slap House & Dance Remixes': 'CLUB / EDM',
  'Nu-Disco, Funky House & Classic Disco/Soul Remixes': 'NU-DISCO',
  '80s New Wave, Synth-Pop & 80s Rock': '80s',
  '70s Classic Rock, Soft Rock, Disco & Motown': '70s',
  'Country, Americana & Roots': 'COUNTRY',
  '90s–Modern Pop, R&B, Hip-Hop & Indie Rock': 'POP / R&B',
  'Latin & Reggaeton': 'LATIN',
  'K-Pop & Asian Pop': 'K-POP',
  'Rock, Alternative & Metal': 'ROCK',
  'International & Afro': 'INTL',
  'Other / unknown': 'OTHER',
  // Classic TV genres and sources (same drawer, shorter names for the keys; the full name shows on hover)
  'Sitcoms & Comedy': 'SITCOMS', 'Crime & Spy': 'CRIME / SPY', Westerns: 'WESTERNS', 'Sci-Fi': 'SCI-FI', 'Soaps & Drama': 'DRAMA', 'Late Night & Talk': 'TALK / GAMES', Cartoons: 'CARTOONS', Documentary: 'DOCS',
  'Classic TV Channel': 'CLASSIC TV', 'YouTube Primetime': 'PRIMETIME', 'Best History Documentaries': 'HISTORY', 'Best Documentaries': 'DOCS', 'My Playlists': 'MY LISTS',
};
export const shortGenre = (g: string) => (g === 'All' ? 'ALL' : SHORT[g] ?? (g.length > 12 ? `${g.slice(0, 11)}…` : g.toUpperCase()));

export default function GenreDrawer({ genre, items, onPick, name = 'GENRE' }: { genre: string; items: [string, number][]; onPick: (g: string) => void; name?: string }) {
  const [open, setOpen] = useState(false);
  const uid = useId();
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const hover = (v: boolean) => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen(v), v ? 80 : 220); };
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', down); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const cur = items.find(([g]) => g === genre);
  return (
    <div ref={box} className="relative" onPointerEnter={(e) => { if (e.pointerType === 'mouse') hover(true); }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') hover(false); }}>
      <button type="button" aria-haspopup="true" aria-expanded={open} aria-controls={uid} onClick={() => setOpen((o) => !o)}
        className={`ck-key ck-key--sm w-full justify-between${open ? ' is-latched' : ''}`}>
        <span className="text-neutral-400">{name}</span>
        <span className="text-[var(--ajn-accent)]">{shortGenre(genre)}</span>
        <span className="text-neutral-500">{cur ? cur[1] : ''}</span>
        <span aria-hidden className={`transition-transform ${open ? 'rotate-180' : ''}`}>▾</span>
      </button>
      {open && (
        <div className="absolute left-0 right-0 top-full z-30 pt-2">
          <div id={uid} role="group" aria-label={name} className="grid grid-cols-2 gap-1.5 rounded-xl border border-neutral-800 bg-neutral-950/95 p-1.5 shadow-xl backdrop-blur-md">
            {items.map(([g, n]) => (
              <button key={g} type="button" title={g} aria-pressed={genre === g} onClick={() => { onPick(g); setOpen(false); }}
                className="ck-key ck-key--genre flex-col gap-0">
                <span>{shortGenre(g)}</span><span className="text-[10px] font-normal text-neutral-400">{n}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
