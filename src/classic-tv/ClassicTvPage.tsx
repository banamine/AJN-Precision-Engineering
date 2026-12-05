/* CLASSIC TV (TC Classics). One YouTube episode on screen at a time, swapped behind barn doors (same wall template as Hearings:
 * src/barn-doors/wallTemplate.ts). Show by show, in order: pick a show, it plays season 1 episode 1 onward and carries on into the
 * next show when it runs out. Reads public/tc_classics.json (made offline by tools/classic-tv/resolve.py). No made-up episodes:
 * if the file is missing or empty the page says so. An episode that will not play is skipped AND shown in the log with the reason. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadTcClassics } from './data';
import { EMPTY_PROGRESS, loadProgress, recordEpisode, saveProgress, showByShowOrder, startEpisodeId, startShow, type TcProgress } from './order';
import type { TcEpisode, TcLoad, TcShow } from './types';
import PickDrawer, { type PickItem } from './PickDrawer';
import { readKiosk } from '../music-wall/kiosk';
import { ClickShield, HoldLockButton } from '../music-wall/ShieldControls';
import { advance } from '../music-wall/queue';
import { errorText, YT_BUFFERING, YT_ENDED, YT_PAUSED, YT_PLAYING } from '../music-wall/ytPlayer';
import DoorLeaves from '../barn-doors/DoorLeaves';
import type { DoorTarget } from '../barn-doors/useDoorStage';
import { startWallClip, useDoorSoundPref, useWallDoors, WALL_MAX_FAILS_IN_A_ROW, WALL_READY_TIMEOUT_MS } from '../barn-doors/wallTemplate';

interface LogLine { at: string; text: string }
const NO_SHOWS: TcShow[] = [];
const label = (e: TcEpisode) => `${e.showTitle} – ${e.title}`;
const fmtDur = (s: number) => { if (!s) return ''; const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`; };

export default function ClassicTvPage({ stopExistingPlayback }: { stopExistingPlayback?: () => void }) {
  const [wall, setWall] = useState<TcLoad | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'playing' | 'paused' | 'buffering' | 'stopped'>('loading');
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [log, setLog] = useState<LogLine[]>([]);
  const [played, setPlayed] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [diag, setDiag] = useState('player: waiting for episode list');
  const [plateTitle, setPlateTitle] = useState('');
  const [source, setSource] = useState('All');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [soundOn, toggleSound] = useDoorSoundPref();
  const progress = useRef<TcProgress>(EMPTY_PROGRESS);
  useEffect(() => { progress.current = loadProgress(); }, []);
  const cb = useRef<{ lead: () => void; swapped: (t: DoorTarget) => void; backErr: (c: number, t: DoorTarget) => DoorTarget | null; frontErr: (c: number) => void; state: (n: number) => void }>({ lead: () => {}, swapped: () => {}, backErr: () => null, frontErr: () => {}, state: () => {} });
  const doors = useWallDoors({ soundOn, onLead: () => cb.current.lead(), onSwapped: (t) => cb.current.swapped(t), onBackError: (c, t) => cb.current.backErr(c, t), onFrontError: (c) => cb.current.frontErr(c), onState: (n) => cb.current.state(n) }, !!wall && !wall.error);
  const failsRef = useRef(0);
  const kiosk = useMemo(() => readKiosk(window.location.search, window.location.hash), []);
  const [locked, setLocked] = useState(kiosk);   // click shield: on in ?kiosk=1, off otherwise (same rule as the Music Wall)

  const shows = wall?.shows ?? NO_SHOWS;   // stable reference
  const order = useMemo(() => showByShowOrder(shows), [shows]);
  const byId = useMemo(() => new Map(shows.flatMap((s) => s.episodes).map((e) => [e.id, e])), [shows]);
  const live = useRef({ order, currentId, byId, shows });
  live.current = { order, currentId, byId, shows };
  const hasWall = !!wall && !wall.error;
  const firstVid = order.length ? byId.get(order[0])?.vid : undefined;
  const frameSrc = useMemo(() => (firstVid ? `https://www.youtube-nocookie.com/embed/${firstVid}?enablejsapi=1&playsinline=1&rel=0${kiosk ? '&controls=0&disablekb=1&fs=0&iv_load_policy=3' : ''}&origin=${encodeURIComponent(window.location.origin)}` : ''), [firstVid, kiosk]);

  const addLog = useCallback((text: string) => setLog((l) => [{ at: new Date().toLocaleTimeString(), text }, ...l].slice(0, 10)), []);
  useEffect(() => { let on = true; loadTcClassics().then((w) => { if (on) setWall(w); }); return () => { on = false; }; }, []);

  // where Start goes, and what the brass plate names before anything has played
  const startId = useMemo(() => { const s = startShow(shows, progress.current); return s ? startEpisodeId(s, progress.current) : null; }, [shows, wall]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (currentId || !startId) return; const e = byId.get(startId); if (e) setPlateTitle(label(e)); }, [currentId, startId, byId]);

  const targetFor = useCallback((id: string): DoorTarget | null => {
    const e = live.current.byId.get(id);
    return e ? { id, vid: e.vid, title: label(e), label: 'UP NEXT' } : null;
  }, []);

  const playClip = useCallback((id: string) => {
    const tg = targetFor(id);
    if (!tg || !doors.ready) return;
    stopExistingPlayback?.();
    setPlayerError(null);
    setPlateTitle(tg.title);
    startWallClip(doors, tg);
  }, [doors, stopExistingPlayback, targetFor]);

  const step = useCallback((dir: 1 | -1, auto: boolean) => {
    const { order: o, currentId: c } = live.current;
    const r = advance(o, c, dir, 'order');   // show by show: just step through the list (it wraps to the first show at the end)
    if (r.id) { if (!auto) failsRef.current = 0; playClip(r.id); }
  }, [playClip]);

  const skipLine = (id: string | null, code: number) => {
    const e = id ? live.current.byId.get(id) : undefined;
    return `${e ? label(e) : 'episode'}: skipped, ${errorText(code)}`;
  };
  const tooMany = () => {
    setStatus('stopped');
    setPlayerError(`Stopped after ${WALL_MAX_FAILS_IN_A_ROW} unplayable episodes in a row. Check your connection, or re-run tools/classic-tv/resolve.py for a fresh list.`);
  };

  const handleError = useCallback((code: number) => {
    addLog(skipLine(live.current.currentId, code));
    setSkipped((n) => n + 1);
    failsRef.current += 1;
    if (failsRef.current >= WALL_MAX_FAILS_IN_A_ROW) { tooMany(); return; }
    step(1, true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addLog, step]);

  useEffect(() => {
    if (doors.setupError) { setStatus('stopped'); setDiag('player: script failed'); setPlayerError(doors.setupError); }
    else if (doors.ready) { setDiag('players: both ready'); setPlayerError(null); setStatus((s) => (s === 'loading' ? 'ready' : s)); }
    else if (hasWall) setDiag('player: loading YouTube script…');
  }, [doors.ready, doors.setupError, hasWall]);
  useEffect(() => {
    if (!hasWall || doors.ready || doors.setupError) return;
    const t = window.setTimeout(() => { setStatus('stopped'); setPlayerError(`The YouTube players did not become ready within ${WALL_READY_TIMEOUT_MS / 1000}s. Embeds may be blocked in this preview (try the published/full-window app).`); }, WALL_READY_TIMEOUT_MS);
    return () => window.clearTimeout(t);
  }, [hasWall, doors.ready, doors.setupError]);
  useEffect(() => { if (doors.error) setPlayerError(doors.error.replace(/\bsong\b/g, 'episode')); }, [doors.error]);

  cb.current = {
    lead: () => { setPlayed((n) => n + 1); step(1, true); },
    swapped: (t) => {
      const e = live.current.byId.get(t.id);
      if (e) { progress.current = recordEpisode(progress.current, e.showId, e.vid); saveProgress(progress.current); }
      setCurrentId(t.id); setPlateTitle('');
    },
    backErr: (code, t) => {
      addLog(skipLine(t.id, code));
      setSkipped((n) => n + 1);
      failsRef.current += 1;
      if (failsRef.current >= WALL_MAX_FAILS_IN_A_ROW) { tooMany(); return null; }
      const r = advance(live.current.order, t.id, 1, 'order');
      const nt = r.id && r.id !== t.id ? targetFor(r.id) : null; if (nt) setPlateTitle(nt.title);
      return nt;
    },
    frontErr: (code) => handleError(code),
    state: (n) => {
      if (n === YT_PLAYING) { failsRef.current = 0; setStatus('playing'); }
      else if (n === YT_PAUSED) setStatus('paused');
      else if (n === YT_BUFFERING || n === YT_ENDED) setStatus('buffering');
    },
  };

  useEffect(() => { const ae = document.activeElement; if (locked && ae instanceof HTMLIFrameElement && (ae === doors.frameA.current || ae === doors.frameB.current)) ae.blur(); }, [locked, doors.frameA, doors.frameB]);

  const current = currentId ? byId.get(currentId) : undefined;
  const idx = currentId ? order.indexOf(currentId) : -1;
  const upNext = (idx >= 0 ? order.slice(idx + 1, idx + 4) : startId ? [startId] : []).map((i) => byId.get(i)).filter((e): e is TcEpisode => !!e);
  const busy = doors.phase === 'CLOSING' || doors.phase === 'CLOSED' || doors.phase === 'OPENING';
  const canPlay = status !== 'loading' && !!order.length && doors.ready && !busy;
  const currentShowIdx = current ? shows.findIndex((s) => s.id === current.showId) : -1;

  const start = () => { if (!currentId) { if (startId) playClip(startId); } else if (status === 'paused') doors.resume(); else doors.pause(); };
  const playShow = (s: TcShow) => { const id = startEpisodeId(s, progress.current); if (id) playClip(id); };
  const nextShow = () => { const s = shows[(currentShowIdx + 1) % Math.max(1, shows.length)]; if (s) playShow(s); };
  const sources = useMemo(() => { const m = new Map<string, number>(); for (const s of shows) m.set(s.source, (m.get(s.source) ?? 0) + 1); return [...m.entries()]; }, [shows]);
  const sourceItems: PickItem[] = useMemo(() => [{ key: 'All', label: 'All sources', count: shows.length }, ...sources.map(([k, n]) => ({ key: k, label: k, count: n }))], [sources, shows.length]);
  const showItems: PickItem[] = useMemo(() => shows.filter((s) => source === 'All' || s.source === source).map((s) => ({ key: s.id, label: s.title, sub: `${s.episodes.length}` })), [shows, source]);
  const selected = shows.find((s) => s.id === selectedId) ?? (current ? shows.find((s) => s.id === current.showId) : undefined);
  useEffect(() => { if (current) setSelectedId(current.showId); }, [current?.showId]);   // eslint-disable-line react-hooks/exhaustive-deps
  const pickSource = (k: string) => setSource(k);
  const pickShow = (id: string) => { setSelectedId(id); const s = shows.find((x) => x.id === id); if (s && canPlay) playShow(s); };

  if (!wall) return <p role="status" className="text-sm text-neutral-400">Loading Classic TV…</p>;
  if (wall.error) return (
    <section className="rounded-xl border border-neutral-800 bg-neutral-950 p-5">
      <h1 className="text-lg font-semibold text-neutral-100">CLASSIC TV</h1>
      <p role="alert" className="mt-2 text-sm text-amber-300">{wall.error}</p>
    </section>
  );

  const epCount = order.length;
  return (
    <section aria-label="Classic TV" className="w-full min-w-0 max-w-full overflow-x-hidden">
      <div className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-start"
        style={{ '--mw-video': 'min(66%, max(24rem, calc((100dvh - 13rem) * 16 / 9)))' } as React.CSSProperties}>
        <div className="flex min-w-0 flex-col gap-2 lg:w-[var(--mw-video)] lg:shrink-0">
          <header className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-semibold text-neutral-100">CLASSIC TV</h1>
            <span className="text-xs text-neutral-500">{shows.length} shows · {epCount} episodes</span>
          </header>
          <div className="bd-stage relative aspect-video w-full overflow-hidden rounded-xl border border-neutral-800 bg-black" data-testid="classic-tv-player">
            {(['A', 'B'] as const).map((k) => (
              <iframe key={k} ref={k === 'A' ? doors.frameA : doors.frameB} src={frameSrc} title={`Classic TV player ${k}`} tabIndex={locked ? -1 : undefined}
                className="absolute inset-0 h-full w-full border-0" style={{ zIndex: doors.front === k ? 2 : 1 }}
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
            ))}
            <DoorLeaves closed={doors.closed || (hasWall && !currentId && doors.phase === 'IDLE')} label="UP NEXT" title={plateTitle} />
            <ClickShield locked={locked} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => step(-1, false)} disabled={!canPlay} className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200 disabled:opacity-40">Prev</button>
            <button type="button" onClick={start} disabled={!canPlay} className="rounded-md border border-[var(--ajn-accent)] px-4 py-1.5 text-sm font-semibold text-neutral-100 disabled:opacity-40">
              {!currentId ? 'Start' : status === 'paused' ? 'Play' : 'Pause'}
            </button>
            <button type="button" onClick={() => step(1, false)} disabled={!canPlay} className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200 disabled:opacity-40">Next</button>
            <button type="button" onClick={nextShow} disabled={!canPlay || !currentId || shows.length < 2} className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200 disabled:opacity-40">Next show</button>
            <button type="button" onClick={toggleSound} aria-pressed={soundOn} className="rounded-md border border-neutral-700 px-3 py-1.5 text-xs text-neutral-300">Door sound {soundOn ? 'on' : 'off'}</button>
            <HoldLockButton locked={locked} onToggle={() => setLocked((v) => !v)} />
            <span role="status" aria-live="polite" className="ml-2 text-xs text-neutral-400">{status === 'loading' ? 'Loading player…' : status} · {played} finished · {skipped} skipped</span>
          </div>
          {current && <p className="text-xs text-neutral-400" data-testid="classic-tv-strip">{[current.seasonLabel, `Episode ${current.n} of ${current.seasonSize}`, fmtDur(current.dur), `Show ${currentShowIdx + 1} of ${shows.length}`].filter(Boolean).join(' · ')}</p>}
          {diag !== 'players: both ready' && <p className="text-[11px] text-neutral-600" data-testid="classic-tv-diag">{diag}</p>}
          {playerError && <p role="alert" className="text-sm text-amber-300">{playerError}</p>}
          {wall.skipped > 0 && <p className="text-[11px] text-neutral-600">{wall.skipped} rows in tc_classics.json were ignored (bad id, duplicate, or not embeddable).</p>}
        </div>

        <div className="flex min-w-0 flex-col gap-2 lg:flex-1">
          <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-center sm:p-5">
            <p className="text-sm uppercase tracking-wider text-neutral-400">Now playing</p>
            <p className="mt-1 break-words text-3xl font-bold leading-tight text-neutral-100 sm:text-4xl xl:text-5xl">{current ? current.showTitle : 'Press Start'}</p>
            {current && <p className="mt-2 break-words text-lg text-neutral-200 sm:text-xl">{current.title}</p>}
            {current && <p className="mt-2 text-sm text-neutral-400">{[current.seasonLabel, `Episode ${current.n}`, fmtDur(current.dur)].filter(Boolean).join(' · ')}</p>}
            {upNext.length > 0 && (
              <div className="mt-4 border-t border-neutral-800 pt-3">
                <p className="text-sm uppercase tracking-wider text-neutral-500">Up next</p>
                <ol className="mt-1 space-y-0.5">
                  {upNext.map((e, i) => <li key={e.id} className={`truncate text-lg sm:text-xl ${i === 0 ? 'text-neutral-100' : 'text-neutral-400'}`}>{label(e)}</li>)}
                </ol>
              </div>
            )}
          </div>
          {log.length > 0 && (
            <details className="rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-xs text-neutral-400" open>
              <summary className="cursor-pointer text-neutral-300">Playback log ({log.length})</summary>
              <ul className="mt-1 space-y-0.5">{log.map((l, i) => <li key={i}>{l.at} {l.text}</li>)}</ul>
            </details>
          )}
        </div>
      </div>

      <div className="mt-3 rounded-xl border border-neutral-800 bg-neutral-950 p-3" data-testid="classic-tv-shows">
        <div className="grid gap-2 sm:grid-cols-2">
          {sources.length > 1 && <PickDrawer name="SOURCE" testId="classic-tv-source" current={source} items={sourceItems} onPick={pickSource} />}
          <PickDrawer name="SHOW" testId="classic-tv-show-picker" current={selected?.id ?? ''} items={showItems} onPick={pickShow} searchable
            hint={<p className="px-1 pb-1.5 text-[11px] text-neutral-500">Tap a show to play it. {source === 'All' ? `${shows.length}` : showItems.length} shows.</p>} />
        </div>
        {selected && (
          <div className="mt-3 rounded-lg border border-neutral-800 p-3" data-testid="classic-tv-episodes">
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 break-words text-base font-semibold text-neutral-100">{selected.title}{current?.showId === selected.id && <span className="ml-2 text-xs font-normal text-neutral-400">on now</span>}</p>
              <span className="text-xs text-neutral-500">{selected.source} · {selected.episodes.length} episodes</span>
              <button type="button" onClick={() => playShow(selected)} disabled={!canPlay} className="rounded-md border border-[var(--ajn-accent)] px-3 py-1 text-xs font-semibold text-neutral-100 disabled:opacity-40">{progress.current.byShow[selected.id] ? 'Resume' : 'Play'}</button>
            </div>
            <div className="mt-2 space-y-1">
              {selected.seasons.map((se) => {
                const hasCur = se.episodes.some((e) => e.id === currentId);
                return (
                  <details key={se.key} open={hasCur || selected.seasons.length === 1 ? true : undefined} className="rounded-md border border-neutral-800">
                    <summary className="cursor-pointer px-2.5 py-1.5 text-sm text-neutral-300">{se.label} <span className="text-xs text-neutral-500">· {se.episodes.length} episodes</span></summary>
                    <ol className="max-h-64 space-y-0.5 overflow-y-auto overscroll-contain px-1 pb-1 text-sm">
                      {se.episodes.map((e) => (
                        <li key={e.id}><button type="button" disabled={!canPlay || e.id === currentId} onClick={() => playClip(e.id)}
                          className={`w-full truncate rounded px-2 py-1 text-left ${e.id === currentId ? 'bg-neutral-800 text-neutral-100' : 'text-neutral-300 hover:bg-neutral-900 disabled:opacity-50'}`}>{e.n}. {e.title}{e.dur ? ` · ${fmtDur(e.dur)}` : ''}</button></li>
                      ))}
                    </ol>
                  </details>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
