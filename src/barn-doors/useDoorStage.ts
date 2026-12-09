/* Two-player YouTube ping-pong with barn-door transitions, driven by TARGETS (a video id + labels) instead of a fixed
 * queue, so any page can use it (Music Wall). The page decides WHAT plays next; this hook only does the doors.
 * Rules (engine.ts): close LEAD_SEC before the end, next clip loads muted behind the closed doors, doors open only
 * after YouTube reports it PLAYING. A clip that will not play is reported to the page (backup/skip) or, failing that,
 * the doors stay shut and an error shows. No silent fallbacks. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { loadYouTubeApi, YT_ENDED, YT_HOST } from '../music-wall/ytPlayer';
import { canOpen, CLOSE_MS, CONFIRM_SEC, LEAD_SEC, LOAD_TIMEOUT_MS, MIN_CLOSED_SEC, OPEN_MS } from './engine';

interface Player {
  loadVideoById(id: string): void; playVideo(): void; pauseVideo(): void; stopVideo(): void; destroy(): void;
  getPlayerState(): number; getCurrentTime(): number; getDuration(): number;
  mute(): void; unMute(): void; setVolume(v: number): void;
}
type Key = 'A' | 'B';
export type StagePhase = 'IDLE' | 'PLAYING' | 'CLOSING' | 'CLOSED' | 'OPENING' | 'ERROR';
export interface DoorTarget { id: string; vid: string; title: string; label: string; pickIdx?: number }
const other = (k: Key): Key => (k === 'A' ? 'B' : 'A');

export interface DoorStageOptions {
  soundOn: boolean;
  /** extra pause (ms) after the next clip is confirmed playing and BEFORE the doors start to open. Default 0 = unchanged. */
  openDelayMs?: number;
  /** extra pause (ms) with the doors SHUT, after they have closed and BEFORE the next clip starts loading/playing (go). Default 0 = unchanged. */
  startDelayMs?: number;
  /** later clips only: how long (s) the next clip must already have been playing, behind the shut doors, before the doors start to open. Default = engine CONFIRM_SEC. */
  openAfterSec?: number;
  /** first clip of a wall (started behind the shut start-screen doors): same idea. Default = engine CONFIRM_SEC (the old behaviour). */
  openFirstAfterSec?: number;
  /** later clips only: the next clip's sound is on from the moment it starts behind the shut doors (and the old clip is stopped when the doors are shut),
   *  instead of being muted until the doors open and faded in. Default false = unchanged. */
  audioBehindDoors?: boolean;
  /** the front clip is within LEAD_SEC of its end (or ended): the page should call go() with the next target */
  onLead: () => void;
  /** a target is now on air (called while the doors are still shut, or at once for startNow) */
  onSwapped: (t: DoorTarget) => void;
  /** the clip behind the doors failed; return a replacement target (backup/skip) or null to stop with an error */
  onBackError: (code: number, t: DoorTarget) => DoorTarget | null;
  /** the front clip failed while playing */
  onFrontError: (code: number) => void;
  /** YouTube state of the FRONT player */
  onState: (state: number) => void;
}

export function useDoorStage(opts: DoorStageOptions, enabled = true) {
  const o = useRef(opts); o.current = opts;
  const frameA = useRef<HTMLIFrameElement | null>(null);
  const frameB = useRef<HTMLIFrameElement | null>(null);
  const players = useRef<{ A: Player | null; B: Player | null }>({ A: null, B: null });
  const readyCount = useRef(0);
  const [ready, setReady] = useState(false);
  const [phase, setPhaseState] = useState<StagePhase>('IDLE');
  const [front, setFront] = useState<Key>('A');
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const S = useRef({ phase: 'IDLE' as StagePhase, front: 'A' as Key, leadFired: false, swapping: false });
  const ctx = useRef<{ k: Key; target: DoorTarget; loadAt: number; closedAt: number; first?: boolean } | null>(null);
  const timers = useRef<number[]>([]);
  const sounds = useRef<{ close: HTMLAudioElement | null; open: HTMLAudioElement | null }>({ close: null, open: null });

  const setPhase = useCallback((p: StagePhase) => { S.current.phase = p; setPhaseState(p); }, []);
  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); };
  const play = (w: 'close' | 'open') => { if (!o.current.soundOn) return; try { const a = sounds.current[w]; if (a) { a.currentTime = 0; void a.play().catch(() => { /* autoplay refused: silent doors */ }); } } catch { /* no audio */ } };
  const fail = useCallback((msg: string) => { setPhase('ERROR'); setError(msg); }, [setPhase]);

  const loadBack = useCallback((t: DoorTarget) => {
    const k = other(S.current.front); const p = players.current[k];
    if (!p) { fail('The second player is not ready.'); return; }
    ctx.current = { k, target: t, loadAt: performance.now(), closedAt: ctx.current?.closedAt || performance.now() };
    setError(null); setPhase('CLOSED');
    if (o.current.audioBehindDoors) {
      try { players.current[S.current.front]?.stopVideo(); } catch { /* old player gone */ }   // doors are shut: the old clip's last seconds are not shown, so do not let them be heard under the new one
      p.unMute(); p.setVolume(100);
    } else p.mute();
    p.loadVideoById(t.vid);
  }, [fail, setPhase]);

  const swap = useCallback(() => {
    const c = ctx.current; if (!c || S.current.swapping) return;   // swapping: the open is already scheduled (tick runs every 250 ms)
    S.current.swapping = true;
    const old = S.current.front; const np = players.current[c.k];
    S.current.front = c.k; S.current.leadFired = false; setFront(c.k);
    try { players.current[old]?.stopVideo(); } catch { /* old player gone */ }
    o.current.onSwapped(c.target);
    later(() => {
      S.current.swapping = false; setPhase('OPENING'); setClosed(false); play('open');
      if (np && !o.current.audioBehindDoors) { np.setVolume(0); np.unMute(); const st = performance.now(); const ramp = () => { const x = Math.min(1, (performance.now() - st) / OPEN_MS); try { np.setVolume(Math.round(100 * x)); } catch { /* gone */ } if (x < 1) requestAnimationFrame(ramp); }; ramp(); }
      later(() => { ctx.current = null; setPhase('PLAYING'); }, OPEN_MS);
    }, 120 + Math.max(0, o.current.openDelayMs ?? 0));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setPhase]);

  /** the very first clip is playing behind the shut doors: report it, then open the doors onto it */
  const openFirst = useCallback(() => {
    const c = ctx.current; if (!c || S.current.swapping) return;
    S.current.swapping = true;
    const np = players.current[c.k];
    o.current.onSwapped(c.target);
    later(() => {
      S.current.swapping = false; setPhase('OPENING'); setClosed(false); play('open');
      if (np) { np.setVolume(0); np.unMute(); const st = performance.now(); const ramp = () => { const x = Math.min(1, (performance.now() - st) / OPEN_MS); try { np.setVolume(Math.round(100 * x)); } catch { /* gone */ } if (x < 1) requestAnimationFrame(ramp); }; ramp(); }
      later(() => { ctx.current = null; setPhase('PLAYING'); }, OPEN_MS);
    }, 120);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setPhase]);

  const backFailed = useCallback((code: number) => {
    const c = ctx.current; if (!c) return;
    const rep = o.current.onBackError(code, c.target);
    if (rep) loadBack(rep); else fail(code === -1 ? 'The next song did not start within 20 s. Doors stay shut; press Next.' : `The next song could not play (code ${code}). Doors stay shut; press Next.`);
  }, [fail, loadBack]);

  const tick = useCallback(() => {
    const ph = S.current.phase;
    if (ph === 'PLAYING') {
      const p = players.current[S.current.front]; if (!p) return;
      const d = p.getDuration() || 0; const t = p.getCurrentTime() || 0;
      if (d > 0 && d - t <= LEAD_SEC && !S.current.leadFired) { S.current.leadFired = true; o.current.onLead(); }
    } else if (ph === 'CLOSED' && ctx.current && ctx.current.loadAt > 0) {
      const c = ctx.current; const bp = players.current[c.k]; if (!bp) return;
      if (performance.now() - c.loadAt > LOAD_TIMEOUT_MS) { backFailed(-1); return; }
      if (canOpen({ closedForSec: (performance.now() - c.closedAt) / 1000, nextState: bp.getPlayerState(), nextTime: (bp.getCurrentTime() || 0) + (CONFIRM_SEC - ((c.first ? o.current.openFirstAfterSec : o.current.openAfterSec) ?? CONFIRM_SEC)) })) { if (c.first) openFirst(); else swap(); }
    }
  }, [backFailed, swap, openFirst]);

  useEffect(() => {
    if (!enabled || !frameA.current || !frameB.current) return;
    let dead = false;
    const t = window.setInterval(tick, 250);
    sounds.current = { close: new Audio('/audio/barn-doors/close.mp3'), open: new Audio('/audio/barn-doors/open.mp3') };
    loadYouTubeApi().then((YT) => {
      if (dead) return;
      const Ctor = YT.Player as unknown as new (el: HTMLElement, op: { host: string; events: Record<string, (e: { data: number }) => void> }) => Player;
      (['A', 'B'] as Key[]).forEach((k) => {
        const el = k === 'A' ? frameA.current : frameB.current; if (!el) return;
        players.current[k] = new Ctor(el, { host: YT_HOST, events: {
          onReady: () => { readyCount.current += 1; if (readyCount.current >= 2) setReady(true); },
          onStateChange: (e) => {
            if (k === S.current.front) {
              o.current.onState(e.data);
              if (e.data === YT_ENDED && S.current.phase === 'PLAYING') o.current.onLead();
            }
          },
          onError: (e) => {
            if (ctx.current?.k === k && (S.current.phase === 'CLOSED' || S.current.phase === 'CLOSING')) backFailed(e.data);
            else if (k === S.current.front && S.current.phase === 'PLAYING') o.current.onFrontError(e.data);
          },
        } });
      });
    }).catch((e: unknown) => { if (!dead) setSetupError(e instanceof Error ? e.message : String(e)); });
    return () => {
      dead = true; S.current.swapping = false; window.clearInterval(t); timers.current.forEach((x) => window.clearTimeout(x)); timers.current = [];
      (['A', 'B'] as Key[]).forEach((k) => { try { players.current[k]?.destroy(); } catch { /* already gone */ } players.current[k] = null; });
      readyCount.current = 0; sounds.current = { close: null, open: null };
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  /** first song: no doors, plays at once in the front player */
  const startNow = useCallback((t: DoorTarget) => {
    const p = players.current[S.current.front]; if (!p) return;
    S.current.leadFired = false; setError(null); setClosed(false);
    p.unMute(); p.setVolume(100); p.loadVideoById(t.vid); setPhase('PLAYING'); o.current.onSwapped(t);
  }, [setPhase]);

  /** any later song: doors close, it loads behind them, doors open. Returns false when a transition is already running. */
  const go = useCallback((t: DoorTarget): boolean => {
    const ph = S.current.phase;
    if (ph === 'ERROR' && ctx.current) { loadBack(t); return true; }          // doors already shut after a failure: just try this one
    if (ph !== 'PLAYING') return false;
    ctx.current = { k: other(S.current.front), target: t, loadAt: 0, closedAt: 0 };
    setPhase('CLOSING'); setClosed(true); play('close');
    later(() => { if (ctx.current) ctx.current.closedAt = performance.now(); }, CLOSE_MS);
    later(() => { if (ctx.current) loadBack(t); }, CLOSE_MS + Math.max(0, o.current.startDelayMs ?? 0));   // doors shut, short pause, THEN the clip starts
    return true;
  }, [loadBack, setPhase]);


  /** first clip with doors that start SHUT: it starts behind the closed doors (muted), and the doors open once it is really playing */
  const startBehind = useCallback((t: DoorTarget) => {
    const p = players.current[S.current.front]; if (!p) return;
    S.current.leadFired = false; setError(null); setClosed(true);
    const now = performance.now();
    ctx.current = { k: S.current.front, target: t, loadAt: now, closedAt: now - MIN_CLOSED_SEC * 1000, first: true };
    setPhase('CLOSED'); p.mute(); p.loadVideoById(t.vid);
  }, [setPhase]);

  const pause = useCallback(() => { try { players.current[S.current.front]?.pauseVideo(); } catch { /* gone */ } }, []);
  const resume = useCallback(() => { try { players.current[S.current.front]?.playVideo(); } catch { /* gone */ } }, []);

  /** STOP: cancel any door move, stop both players, shut the doors and go back to the idle (Start screen) state */
  const stop = useCallback(() => {
    timers.current.forEach((x) => window.clearTimeout(x)); timers.current = [];
    (['A', 'B'] as Key[]).forEach((k) => { try { players.current[k]?.stopVideo(); } catch { /* gone */ } });
    ctx.current = null; S.current.leadFired = false; S.current.swapping = false;
    setError(null); setClosed(true); setPhase('IDLE');
  }, [setPhase]);

  return { frameA, frameB, ready, phase, front, closed, error, setupError, startNow, startBehind, go, pause, resume, stop };
}
