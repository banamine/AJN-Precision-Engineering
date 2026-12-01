/* Click shield for PRIVATE kiosk / On Air use only (see ?kiosk=1). A transparent layer over the video blocks clicks,
 * hover pop-ups and right-click; the padlock (outside the video, hold 1s) turns it on/off. YouTube's developer policies
 * discourage covering the embedded player, so this is off by default and must not be enabled on a public site. */
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent, type KeyboardEvent as RKeyboardEvent } from 'react';

export function ClickShield({ locked }: { locked: boolean }) {
  if (!locked) return null;
  return (
    <div aria-hidden="true" data-testid="click-shield" className="absolute inset-0 z-10" style={{ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}
      onContextMenu={(e) => e.preventDefault()} onClick={(e) => { e.preventDefault(); e.stopPropagation(); }} />
  );
}

export function HoldLockButton({ locked, onToggle, holdMs = 1000 }: { locked: boolean; onToggle: () => void; holdMs?: number }) {
  const [progress, setProgress] = useState(0);
  const raf = useRef<number | null>(null);
  const start = useRef<number | null>(null);
  const toggleRef = useRef(onToggle); toggleRef.current = onToggle;

  const cancel = useCallback(() => {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null; start.current = null; setProgress(0);
  }, []);

  const begin = useCallback(() => {
    if (start.current !== null) return;
    start.current = performance.now();
    const tick = (now: number) => {
      if (start.current === null) return;
      const p = Math.min(1, (now - start.current) / holdMs);
      setProgress(p);
      if (p >= 1) { cancel(); toggleRef.current(); } else raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  }, [cancel, holdMs]);

  useEffect(() => cancel, [cancel]);

  const down = (e: RPointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture not supported */ }
    begin();
  };
  const key = (e: RKeyboardEvent<HTMLButtonElement>) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); begin(); } };
  const keyUp = (e: RKeyboardEvent<HTMLButtonElement>) => { if (e.key === 'Enter' || e.key === ' ') cancel(); };

  const r = 11, c = 2 * Math.PI * r;
  return (
    <button type="button" data-testid="shield-padlock" onPointerDown={down} onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel}
      onKeyDown={key} onKeyUp={keyUp} onBlur={cancel} onContextMenu={(e) => e.preventDefault()}
      aria-pressed={locked}
      aria-label={locked ? 'Shield on. Hold for one second to turn it off.' : 'Shield off. Hold for one second to turn it on.'}
      title={locked ? 'Shield ON (hold 1s to unlock)' : 'Shield OFF (hold 1s to lock)'}
      className={`relative flex h-9 items-center gap-1.5 rounded-md border px-2.5 text-xs ${locked ? 'border-sky-500/60 text-sky-200' : 'border-neutral-700 text-neutral-300'}`}
      style={{ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}>
      <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true" style={{ pointerEvents: 'none' }}>
        <circle cx="13" cy="13" r={r} fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" />
        {progress > 0 && <circle cx="13" cy="13" r={r} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - progress)} transform="rotate(-90 13 13)" />}
        <rect x="8" y="12" width="10" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d={locked ? 'M10 12V10a3 3 0 0 1 6 0v2' : 'M10 12V10a3 3 0 0 1 5.8-1'} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      <span>{locked ? 'Shield on' : 'Shield off'}</span>
    </button>
  );
}
