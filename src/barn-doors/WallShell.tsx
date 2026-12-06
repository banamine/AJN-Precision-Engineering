/* ONE layout for every wall page (Hearings, Music Wall, Classic TV). The page passes slots; this file owns the geometry:
 * header row, the stage (two YouTube iframes + barn doors + click shield), the control row, the side panel and the slide-in drawer.
 * - The video is as big as the window allows: its width follows the height left over (100dvh minus what sits above and under it,
 *   measured with a ResizeObserver, so a wrapped title or status line can never push the page past the window). See wallShell.css.
 * - Full screen is OUR button on the stage wrapper, so the doors stay in view. The iframes have no full-screen permission and carry fs=0
 *   (see wallFrameSrc in wallTemplate.ts), so there is no way around the doors. A slim control strip appears under the video in full screen. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import DoorLeaves from './DoorLeaves';
import { ClickShield } from '../music-wall/ShieldControls';
import './wallShell.css';

interface FsDocument extends Document { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void }
interface FsElement extends HTMLElement { webkitRequestFullscreen?: () => Promise<void> | void }
const fsDoc = (): FsDocument => document as FsDocument;
const fsElement = (): Element | null => fsDoc().fullscreenElement ?? fsDoc().webkitFullscreenElement ?? null;
/** false on iPhone Safari (no element full screen there): the button is then simply not shown */
export const fullscreenSupported = (): boolean => typeof document !== 'undefined' && !!(document.fullscreenEnabled || fsDoc().webkitFullscreenEnabled);

export interface WallShellProps {
  label: string;                       // aria-label of the section
  stageTestId: string;
  header: ReactNode;                   // title, counts, order buttons (the Full screen button is added after it)
  frames: { refA: RefObject<HTMLIFrameElement | null>; refB: RefObject<HTMLIFrameElement | null>; front: 'A' | 'B'; src: string; title: string };
  doorsClosed: boolean; plateTitle: string; locked: boolean;
  transport: ReactNode;                // control row under the video
  fsTransport: ReactNode;              // the few buttons kept in full screen (Prev / Play / Next ...)
  notes?: ReactNode;                   // status lines under the controls
  side: ReactNode;                     // Now playing card, log
  drawer?: ReactNode;                  // slide-in queue / filters (absolute, right edge)
  below?: ReactNode;                   // extra content under everything (scrolls with the page, not counted in the video size)
}

export default function WallShell(p: WallShellProps) {
  const root = useRef<HTMLElement>(null);
  const left = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [isFs, setIsFs] = useState(false);
  const canFs = useMemo(() => fullscreenSupported(), []);

  useLayoutEffect(() => {
    const r = root.current, l = left.current, b = box.current;
    if (!r || !l || !b) return;
    let last = '';
    const measure = () => {
      if (fsElement() === b) return;   // the box is the whole screen: nothing to measure
      const top = Math.round(b.getBoundingClientRect().top + window.scrollY);   // page y where the video starts (nav + header above it)
      const main = r.closest('main');
      const pad = main ? Math.round(parseFloat(getComputedStyle(main).paddingBottom) || 0) : 0;
      const below = Math.max(0, Math.round(l.getBoundingClientRect().bottom - b.getBoundingClientRect().bottom));   // control row + notes under the video
      const chrome = below;
      const key = `${top}|${pad}|${chrome}`;
      if (key === last) return;
      last = key;
      r.style.setProperty('--wall-top', `${top}px`); r.style.setProperty('--wall-pad', `${pad}px`); r.style.setProperty('--wall-chrome', `${chrome}px`);
    };
    // Only what is really fixed to the bottom of the window (phone tab bar, floating player bar) is reserved. A hidden dock reserves nothing.
    const reserve = () => {
      let top = window.innerHeight;
      document.querySelectorAll<HTMLElement>('[class*="fixed"], .ajn-dock').forEach((el) => {
        const cs = getComputedStyle(el); if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden') return;
        const b = el.getBoundingClientRect();
        if (b.height > 8 && b.width > 8 && b.bottom >= window.innerHeight - 4 && b.top > window.innerHeight * 0.5) top = Math.min(top, b.top);
      });
      const px = top >= window.innerHeight ? 12 : Math.min(200, Math.round(window.innerHeight - top + 8));
      const v = `${px}px`;
      if (document.documentElement.style.getPropertyValue('--wall-bottom-reserve') !== v) { document.documentElement.style.setProperty('--wall-bottom-reserve', v); measure(); }
    };
    const tick = () => { reserve(); };
    measure(); tick();
    const timer = window.setInterval(tick, 1000);
    const ro = new ResizeObserver(() => { tick(); measure(); });
    ro.observe(l); ro.observe(document.documentElement);
    window.addEventListener('resize', tick);
    window.visualViewport?.addEventListener('resize', tick);
    return () => { window.clearInterval(timer); document.documentElement.style.removeProperty('--wall-bottom-reserve'); ro.disconnect(); window.removeEventListener('resize', tick); window.visualViewport?.removeEventListener('resize', tick); };
  }, []);

  useEffect(() => {
    const on = () => setIsFs(fsElement() === box.current);
    document.addEventListener('fullscreenchange', on); document.addEventListener('webkitfullscreenchange', on);
    return () => { document.removeEventListener('fullscreenchange', on); document.removeEventListener('webkitfullscreenchange', on); };
  }, []);

  const toggleFs = () => {
    const el = box.current as FsElement | null; if (!el) return;
    if (fsElement() === el) { void (document.exitFullscreen?.() ?? fsDoc().webkitExitFullscreen?.()); return; }
    void (el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.());
  };
  const fsBtn = 'rounded-md border border-neutral-700 px-3 py-1.5 text-xs text-neutral-300 hover:text-neutral-100';

  return (
    <section ref={root} aria-label={p.label} className="wall-shell w-full min-w-0 max-w-full overflow-x-hidden">
      <div className="relative min-w-0">
        <div className={`wall-grid${p.drawer ? ' wall-has-drawer' : ''}`}>
          <div ref={left} className="wall-left">
            <header className="wall-head flex flex-wrap items-center gap-2">
              {p.header}
              {canFs && <button type="button" onClick={toggleFs} aria-pressed={isFs} data-testid="wall-fullscreen" className={fsBtn}>Full screen</button>}
            </header>
            <div ref={box} className="wall-box" data-testid="wall-box">
              <div className="bd-stage relative aspect-video w-full overflow-hidden rounded-xl border border-neutral-800 bg-black" data-testid={p.stageTestId}>
                {(['A', 'B'] as const).map((k) => (
                  <iframe key={k} ref={k === 'A' ? p.frames.refA : p.frames.refB} src={p.frames.src} title={`${p.frames.title} ${k}`} tabIndex={p.locked ? -1 : undefined}
                    className="absolute inset-0 h-full w-full border-0" style={{ zIndex: p.frames.front === k ? 2 : 1 }}
                    allow="autoplay; encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" />
                ))}
                <DoorLeaves closed={p.doorsClosed} label="UP NEXT" title={p.plateTitle} />
                <ClickShield locked={p.locked} />
              </div>
              <div className="wall-fs-strip items-center justify-center gap-2 bg-black px-3 py-2" data-testid="wall-fs-strip">
                {p.fsTransport}
                <button type="button" onClick={toggleFs} className={fsBtn}>Exit full screen</button>
              </div>
            </div>
            <div className="wall-trans flex flex-wrap items-center gap-2">{p.transport}</div>
            <div className="wall-notes flex flex-col gap-1">{p.notes}</div>
          </div>
          <div className="wall-side">{p.side}</div>
        </div>
        {p.drawer}
      </div>
      {p.below}
    </section>
  );
}
