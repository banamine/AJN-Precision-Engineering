// Compact picker used by CLASSIC TV: one trigger button; click/tap (or hover with a mouse) opens a drawer. Same look as the Music Wall genre drawer.
// Optional search box at the top of the drawer; the list scrolls inside the drawer, so the page never gets long.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

export interface PickItem { key: string; label: string; count?: number; sub?: string }

export default function PickDrawer({ name, current, items, onPick, searchable, testId, hint }: {
  name: string; current: string; items: PickItem[]; onPick: (key: string) => void; searchable?: boolean; testId?: string; hint?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', down); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  const shown = useMemo(() => { const t = q.trim().toLowerCase(); return t ? items.filter((i) => i.label.toLowerCase().includes(t)) : items; }, [items, q]);
  const cur = items.find((i) => i.key === current);
  return (
    <div ref={box} className="relative min-w-0" data-testid={testId}>
      <button type="button" aria-haspopup="true" aria-expanded={open} onClick={() => { setOpen((o) => !o); setQ(''); }}
        className={`ck-key ck-key--sm w-full justify-between gap-2${open ? ' is-latched' : ''}`}>
        <span className="text-neutral-400">{name}</span>
        <span className="min-w-0 flex-1 truncate text-right text-[var(--ajn-accent)]">{cur ? cur.label : '—'}</span>
        {cur?.count !== undefined && <span className="text-neutral-500">{cur.count}</span>}
        <span aria-hidden className={`transition-transform ${open ? 'rotate-180' : ''}`}>▾</span>
      </button>
      {open && (
        <div className="absolute left-0 right-0 top-full z-30 pt-2">
          <div role="group" aria-label={name} className="rounded-xl border border-neutral-800 bg-neutral-950/95 p-1.5 shadow-xl backdrop-blur-md">
            {searchable && (
              <input type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${name.toLowerCase()}s…`} aria-label={`Search ${name.toLowerCase()}s`}
                className="mb-1.5 w-full rounded-md border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-sm text-neutral-100 placeholder:text-neutral-500" />
            )}
            {hint}
            <ul className="max-h-72 space-y-1 overflow-y-auto overscroll-contain pr-0.5">
              {shown.map((i) => (
                <li key={i.key}>
                  <button type="button" aria-pressed={i.key === current} onClick={() => { onPick(i.key); setOpen(false); }}
                    className={`flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-sm ${i.key === current ? 'border-[var(--ajn-accent)] text-neutral-100' : 'border-neutral-800 text-neutral-300 hover:bg-neutral-900'}`}>
                    <span className="min-w-0 truncate">{i.label}</span>
                    <span className="shrink-0 text-xs text-neutral-500">{i.sub ?? (i.count !== undefined ? i.count : '')}</span>
                  </button>
                </li>
              ))}
              {!shown.length && <li className="px-2 py-2 text-sm text-amber-300">No match for “{q}”.</li>}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
