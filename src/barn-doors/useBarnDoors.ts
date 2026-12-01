/* Two-player YouTube ping-pong with barn-door transitions. Isolated hook: it only touches the two iframes it is
 * given and the two door sounds. Rules and timings live in engine.ts. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText, loadYouTubeApi, YT_ENDED, YT_HOST } from '../music-wall/ytPlayer';
import { canOpen, CLOSE_MS, LOAD_TIMEOUT_MS, nextIndex, OPEN_MS, shouldClose, type QueueItem } from './engine';

interface Player {
  loadVideoById(id: string): void; playVideo(): void; pauseVideo(): void; stopVideo(): void; destroy(): void;
  getPlayerState(): number; getCurrentTime(): number; getDuration(): number;
  mute(): void; unMute(): void; setVolume(v: number): void;
}
type Key = 'A' | 'B';
export type Phase = 'IDLE' | 'PLAYING' | 'CLOSING' | 'CLOSED' | 'OPENING' | 'ERROR';
const other = (k: Key): Key => (k === 'A' ? 'B' : 'A');

export interface BarnDoorsOptions { queue: QueueItem[]; maxPlaySec: number; soundOn: boolean }
export interface BarnDoorsApi {
  frameA: React.RefObject<HTMLIFrameElement | null>; frameB: React.RefObject<HTMLIFrameElement | null>;
  ready: boolean; phase: Phase; front: Key; index: number; nextIdx: number; closed: boolean;
  error: string | null; setupError: string | null; behindSec: number | null; log: string[];
  start: () => void; next: () => void; togglePause: () => void; paused: boolean;
}

export function useBarnDoors({ queue, maxPlaySec, soundOn }: BarnDoorsOptions): BarnDoorsApi {
  const frameA = useRef<HTMLIFrameElement | null>(null);
  const frameB = useRef<HTMLIFrameElement | null>(null);
  const players = useRef<{ A: Player | null; B: Player | null }>({ A: null, B: null });
  const readyCount = useRef(0);
  const [ready, setReady] = useState(false);
  const [phase, setPhaseState] = useState<Phase>('IDLE');
  const [front, setFront] = useState<Key>('A');
  const [index, setIndex] = useState(0);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [behindSec, setBehindSec] = useState<number | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [paused, setPaused] = useState(false);

  const live = useRef({ queue, maxPlaySec, soundOn, phase: 'IDLE' as Phase, front: 'A' as Key, index: 0 });
  live.current.queue = queue; live.current.maxPlaySec = maxPlaySec; live.current.soundOn = soundOn;
  const ctx = useRef<{ k: Key; ni: number; loadAt: number; closedAt: number } | null>(null);
  const timers = useRef<number[]>([]);
  const sounds = useRef<{ close: HTMLAudioElement | null; open: HTMLAudioElement | null }>({ close: null, open: null });

  const addLog = useCallback((t: string) => setLog((l) => [`${new Date().toLocaleTimeString()} ${t}`, ...l].slice(0, 12)), []);
  const setPhase = useCallback((p: Phase) => { live.current.phase = p; setPhaseState(p); }, []);
  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); };

  const play = (which: 'close' | 'open') => {
    if (!live.current.soundOn) return;
    try {
      const a = sounds.current[which]; if (!a) return;
      a.currentTime = 0; void a.play().catch(() => { /* autoplay refused: the doors still work silently */ });
    } catch { /* no audio available */ }
  };

  const fail = useCallback((msg: string) => { setPhase('ERROR'); setError(msg); addLog(`ERROR: ${msg}`); }, [addLog, setPhase]);

  const loadNext = useCallback((ni: number) => {
    const { queue: q, front: f } = live.current;
    const item = q[ni]; const b = other(f); const p = players.current[b];
    if (!item || !p) { fail('Next player is not ready.'); return; }
    ctx.current = { k: b, ni, loadAt: performance.now(), closedAt: ctx.current?.closedAt ?? performance.now() };
    setError(null); setPhase('CLOSED');
    p.mute(); p.loadVideoById(item.videoId);
    addLog(`loading "${item.title}" behind the doors`);
  }, [addLog, fail, setPhase]);

  const beginClose = useCallback(() => {
    if (live.current.phase !== 'PLAYING' && live.current.phase !== 'ERROR') return;
    const ni = nextIndex(live.current.index, live.current.queue.length);
    setPhase('CLOSING'); setClosed(true); play('close');
    ctx.current = { k: other(live.current.front), ni, loadAt: 0, closedAt: 0 };
    later(() => { if (ctx.current) { ctx.current.closedAt = performance.now(); } loadNext(ni); }, CLOSE_MS);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadNext, setPhase]);

  const swap = useCallback(() => {
    const c = ctx.current; if (!c) return;
    const old = live.current.front; const np = players.current[c.k]; const op = players.current[old];
    const behind = (performance.now() - c.closedAt) / 1000;
    live.current.front = c.k; live.current.index = c.ni; setFront(c.k); setIndex(c.ni);
    try { op?.stopVideo(); } catch { /* old player already gone */ }
    addLog(`swap while closed; shut ${behind.toFixed(1)} s, new clip at ${(np?.getCurrentTime() ?? 0).toFixed(1)} s`);
    later(() => {
      setPhase('OPENING'); setClosed(false); play('open'); setBehindSec(behind);
      if (np) { np.setVolume(0); np.unMute(); const st = performance.now(); const ramp = () => { const x = Math.min(1, (performance.now() - st) / OPEN_MS); try { np.setVolume(Math.round(100 * x)); } catch { /* gone */ } if (x < 1) requestAnimationFrame(ramp); }; ramp(); }
      later(() => { ctx.current = null; setPhase('PLAYING'); }, OPEN_MS);
    }, 120);
  }, [addLog, setPhase]);

  const tick = useCallback(() => {
    const ph = live.current.phase;
    if (ph === 'PLAYING') {
      const p = players.current[live.current.front]; if (!p) return;
      if (shouldClose({ duration: p.getDuration() || 0, time: p.getCurrentTime() || 0, maxPlaySec: live.current.maxPlaySec })) beginClose();
    } else if (ph === 'CLOSED' && ctx.current && ctx.current.loadAt > 0) {
      const c = ctx.current; const bp = players.current[c.k]; if (!bp) return;
      if (performance.now() - c.loadAt > LOAD_TIMEOUT_MS) { fail('The next video did not start playing within 20 s. Doors stay shut; press Next to skip it.'); return; }
      if (canOpen({ closedForSec: (performance.now() - c.closedAt) / 1000, nextState: bp.getPlayerState(), nextTime: bp.getCurrentTime() || 0 })) swap();
    }
  }, [beginClose, fail, swap]);

  // build the two players once the iframes exist and there are at least two videos
  const qLen = queue.length;
  useEffect(() => {
    if (qLen < 2 || !frameA.current || !frameB.current) return;
    let dead = false;
    const t = window.setInterval(tick, 250);
    sounds.current = { close: new Audio('/audio/barn-doors/close.mp3'), open: new Audio('/audio/barn-doors/open.mp3') };
    loadYouTubeApi().then((YT) => {
      if (dead) return;
      const Ctor = YT.Player as unknown as new (el: HTMLElement, o: { host: string; events: Record<string, (e: { data: number }) => void> }) => Player;
      (['A', 'B'] as Key[]).forEach((k) => {
        const el = k === 'A' ? frameA.current : frameB.current; if (!el) return;
        players.current[k] = new Ctor(el, { host: YT_HOST, events: {
          onReady: () => { readyCount.current += 1; if (readyCount.current >= 2) setReady(true); },
          onStateChange: (e) => {
            // the front clip ended before the lead rule fired (very short clip): hand over now
            if (e.data === YT_ENDED && k === live.current.front && live.current.phase === 'PLAYING') beginClose();
          },
          onError: (e) => {
            if (ctx.current?.k === k) fail(`Next video: ${errorText(e.data)}. Doors stay shut; press Next to skip it.`);
            else if (k === live.current.front && live.current.phase === 'PLAYING') fail(`This video: ${errorText(e.data)}. Press Next.`);
          },
        } });
      });
    }).catch((e: unknown) => { if (!dead) setSetupError(e instanceof Error ? e.message : String(e)); });
    return () => {
      dead = true; window.clearInterval(t); timers.current.forEach((x) => window.clearTimeout(x)); timers.current = [];
      (['A', 'B'] as Key[]).forEach((k) => { try { players.current[k]?.destroy(); } catch { /* already gone */ } players.current[k] = null; });
      readyCount.current = 0; setReady(false); sounds.current = { close: null, open: null };
      live.current.phase = 'IDLE'; live.current.front = 'A'; live.current.index = 0; ctx.current = null;
      setPhaseState('IDLE'); setFront('A'); setIndex(0); setClosed(false); setError(null);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qLen]);

  const start = useCallback(() => {
    const p = players.current.A; if (!p || live.current.phase !== 'IDLE') return;
    const first = live.current.queue[0]; if (!first) return;
    p.unMute(); p.setVolume(100); p.loadVideoById(first.videoId); setPhase('PLAYING'); setPaused(false); addLog(`start "${first.title}"`);
  }, [addLog, setPhase]);

  const next = useCallback(() => {
    const ph = live.current.phase;
    if (ph === 'PLAYING') { beginClose(); return; }
    if (ph === 'ERROR') {
      if (ctx.current && ctx.current.loadAt > 0) { try { players.current[ctx.current.k]?.stopVideo(); } catch { /* ignore */ } loadNext(nextIndex(ctx.current.ni, live.current.queue.length)); }
      else beginClose();
    }
  }, [beginClose, loadNext]);

  const togglePause = useCallback(() => {
    const p = players.current[live.current.front]; if (!p || live.current.phase !== 'PLAYING') return;
    if (paused) { p.playVideo(); setPaused(false); } else { p.pauseVideo(); setPaused(true); }
  }, [paused]);

  return { frameA, frameB, ready, phase, front, index, nextIdx: nextIndex(index, queue.length), closed, error, setupError, behindSec, log, start, next, togglePause, paused };
}
