/* CLASSIC TV (TC Classics). One YouTube episode on screen at a time, swapped behind barn doors (same wall template as Hearings:
 * src/barn-doors/wallTemplate.ts). Show by show, in order: pick a show, it plays season 1 episode 1 onward and carries on into the
 * next show when it runs out. Reads public/tc_classics.json (made offline by tools/classic-tv/resolve.py). No made-up episodes:
 * if the file is missing or empty the page says so. An episode that will not play is skipped AND shown in the log with the reason. */
import TransportRockers from '../barn-doors/TransportRockers';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadTcFile, loadTcFiles } from './data';
import { EMPTY_PROGRESS, loadProgress, recordEpisode, saveProgress, showByShowOrder, startEpisodeId, startShow, type TcProgress } from './order';
import type { TcEpisode, TcLoad, TcShow } from './types';
import ShowsDrawer from './ShowsDrawer';
import { NO_DRAWER_FILTER, type DrawerFilter } from './drawerFilter';
import { readShowParam } from '../shows/crossRef';
import { readKiosk } from '../music-wall/kiosk';
import { HoldLockButton } from '../music-wall/ShieldControls';
import { advance } from '../music-wall/queue';
import { errorText, YT_BUFFERING, YT_ENDED, YT_PAUSED, YT_PLAYING } from '../music-wall/ytPlayer';
import WallShell from '../barn-doors/WallShell';
import type { DoorTarget } from '../barn-doors/useDoorStage';
import { wallFrameSrc, startWallClip, useDoorSoundPref, useWallDoors, WALL_MAX_FAILS_IN_A_ROW, WALL_READY_TIMEOUT_MS } from '../barn-doors/wallTemplate';

interface LogLine { at: string; text: string }
const NO_SHOWS: TcShow[] = [];
const label = (e: TcEpisode) => `${e.showTitle} – ${e.title}`;
const fmtDur = (s: number) => { if (!s) return ''; const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`; };

/** Which list this page plays. CLASSIC TV and BRITISH TV are the same page on two lists: own file, own title, own remembered place. */
export interface TcVariant {
  file: string; tool: string; title: string; progressKey: string;
  /** more lists loaded with the main one (Podcasters: one file per person); a missing one is named in the drawer, the rest still plays */
  extraFiles?: string[]; extraTool?: string; extraShowRank?: string[];
  /** drawer groups its shows under people: source name -> person (Podcasters). Also turns on tidy titles. */
  people?: Record<string, string>; newestFirst?: boolean;
}
export const CLASSIC_VARIANT: TcVariant = { file: 'tc_classics.json', tool: 'tools/classic-tv/resolve.py', title: 'Classic TV', progressKey: 'ajn.classicTv.progress' };
export const BRITISH_VARIANT: TcVariant = { file: 'british_tv.json', tool: 'tools/classic-tv/resolve.py with tools/classic-tv/sources_british.json', title: 'British TV', progressKey: 'ajn.britishTv.progress' };

export const CANADIAN_VARIANT: TcVariant = { file: 'canadian_tv.json', tool: 'tools/classic-tv/resolve.py with tools/classic-tv/sources_canadian.json', title: 'Canadian TV', progressKey: 'ajn.canadianTv.progress' };
/** PODCASTERS (was TUCKER): Tucker's two lists plus one list per person after him. To add a person: a sources file + one JSON file in public/, one name in extraFiles, and their source name in people. */
export const TUCKER_VARIANT: TcVariant = {
  file: 'tucker_tv.json', tool: 'the Tucker playlist CSV', title: 'Podcasters', progressKey: 'ajn.tuckerTv.progress',   // progress key kept so places already saved still resume
  extraFiles: ['kyle_seraphin_tv.json'], extraTool: 'tools/classic-tv/resolve.py with tools/classic-tv/sources_podcasters.json', extraShowRank: ['Videos', 'Past live shows', 'Shorts'],
  people: { 'Tucker Carlson Tonight (Fox News)': 'Tucker Carlson', 'Tucker Carlson Network': 'Tucker Carlson', 'Kyle Seraphin': 'Kyle Seraphin' }, newestFirst: true,
};

export default function ClassicTvPage({ stopExistingPlayback, variant = CLASSIC_VARIANT }: { stopExistingPlayback?: () => void; variant?: TcVariant }) {
  const [wall, setWall] = useState<TcLoad | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'playing' | 'paused' | 'buffering' | 'stopped'>('loading');
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [log, setLog] = useState<LogLine[]>([]);
  const [played, setPlayed] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [diag, setDiag] = useState('player: waiting for episode list');
  const [plateTitle, setPlateTitle] = useState('');
  const [filter, setFilter] = useState<DrawerFilter>(NO_DRAWER_FILTER);
  const [detailId, setDetailId] = useState<string | null>(null);
  // slide-in drawer: hover (mouse) or tap the edge tab; Escape / outside tap closes; it never moves the video (same as the Music Wall queue)
  const [qOpen, setQOpen] = useState(false);
  const qBox = useRef<HTMLDivElement>(null);
  const qTimer = useRef<number | undefined>(undefined);
  const qHover = (v: boolean) => {
    window.clearTimeout(qTimer.current);
    qTimer.current = window.setTimeout(() => {
      if (!v && qBox.current?.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement) return; // keep open while typing
      setQOpen(v);
    }, v ? 80 : 400);
  };
  useEffect(() => {
    if (!qOpen) return;
    const down = (e: PointerEvent) => { if (qBox.current && !qBox.current.contains(e.target as Node)) setQOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setQOpen(false); };
    document.addEventListener('pointerdown', down); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); };
  }, [qOpen]);
  useEffect(() => () => window.clearTimeout(qTimer.current), []);
  const qToggle = () => setQOpen((o) => !o);
  const [soundOn, toggleSound] = useDoorSoundPref();
  const progress = useRef<TcProgress>(EMPTY_PROGRESS);
  useEffect(() => { progress.current = loadProgress(variant.progressKey); }, [variant.progressKey]);
  const cb = useRef<{ lead: () => void; swapped: (t: DoorTarget) => void; backErr: (c: number, t: DoorTarget) => DoorTarget | null; frontErr: (c: number) => void; state: (n: number) => void }>({ lead: () => {}, swapped: () => {}, backErr: () => null, frontErr: () => {}, state: () => {} });
  const doors = useWallDoors({ soundOn, onLead: () => cb.current.lead(), onSwapped: (t) => cb.current.swapped(t), onBackError: (c, t) => cb.current.backErr(c, t), onFrontError: (c) => cb.current.frontErr(c), onState: (n) => cb.current.state(n) }, !!wall && !wall.error);
  const failsRef = useRef(0);
  const kiosk = useMemo(() => readKiosk(window.location.search, window.location.hash), []);
  const [locked, setLocked] = useState(true);   // click shield: ON at every fresh load on every wall; the padlock (hold 1 s) turns it off while the page is open

  const shows = wall?.shows ?? NO_SHOWS;   // stable reference
  const order = useMemo(() => showByShowOrder(shows), [shows]);
  const byId = useMemo(() => new Map(shows.flatMap((s) => s.episodes).map((e) => [e.id, e])), [shows]);
  const live = useRef({ order, currentId, byId, shows });
  live.current = { order, currentId, byId, shows };
  const hasWall = !!wall && !wall.error;
  const firstVid = order.length ? byId.get(order[0])?.vid : undefined;
  const frameSrc = useMemo(() => wallFrameSrc(firstVid, kiosk, window.location.origin), [firstVid, kiosk]);

  const addLog = useCallback((text: string) => setLog((l) => [{ at: new Date().toLocaleTimeString(), text }, ...l].slice(0, 10)), []);
  useEffect(() => { let on = true; (variant.extraFiles?.length ? loadTcFiles(variant.file, variant.extraFiles, variant.tool, variant.extraTool ?? variant.tool, variant.extraShowRank) : loadTcFile(variant.file, variant.tool)).then((w) => { if (on) setWall(w); }); return () => { on = false; }; }, []);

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
    setPlayerError(`Stopped after ${WALL_MAX_FAILS_IN_A_ROW} unplayable episodes in a row. Check your connection, or re-run ${variant.tool} for a fresh list.`);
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
      if (e) { progress.current = recordEpisode(progress.current, e.showId, e.vid); saveProgress(progress.current, variant.progressKey); }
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
  const stop = () => { failsRef.current = 0; doors.stop(); setCurrentId(null); setStatus('ready'); setPlayerError(null); };
  const playShow = (s: TcShow) => { const id = startEpisodeId(s, progress.current); if (id) playClip(id); };
  const nextShow = () => { const s = shows[(currentShowIdx + 1) % Math.max(1, shows.length)]; if (s) playShow(s); };
  const resumable = progress.current.byShow;
  // opened from a Shows link (#classic-tv?show=ID): open the drawer on that show, do not start it
  useEffect(() => { if (!wall || wall.error) return; const id = readShowParam(window.location.hash); if (id && wall.shows.some((x) => x.id === id)) { setDetailId(id); setQOpen(true); } }, [wall]);

  if (!wall) return <p role="status" className="text-sm text-neutral-400">Loading {variant.title}…</p>;
  if (wall.error) return (
    <section className="rounded-xl border border-neutral-800 bg-neutral-950 p-5">
      <h1 className="text-lg font-semibold text-neutral-100">{variant.title.toUpperCase()}</h1>
      <p role="alert" className="mt-2 text-sm text-amber-300">{wall.error}</p>
    </section>
  );

  const epCount = order.length;
  return (
    <WallShell label={variant.title} stageTestId="classic-tv-player"
      header={<>
            <h1 className="text-lg font-semibold text-neutral-100">{variant.title.toUpperCase()}</h1>
            <span className="text-xs text-neutral-500">{shows.length} shows · {epCount} episodes</span>
            <span className="ml-auto min-[900px]:hidden"><button type="button" onClick={qToggle} aria-expanded={qOpen} aria-controls="ctv-drawer" className="ck-key ck-key--sm">SHOWS <span aria-hidden>{qOpen ? '▴' : '▾'}</span></button></span>
      </>}
      frames={{ refA: doors.frameA, refB: doors.frameB, front: doors.front, src: frameSrc, title: `${variant.title} player` }}
      doorsClosed={doors.closed || (hasWall && !currentId && doors.phase === 'IDLE')} plateTitle={plateTitle} locked={locked}
      transport={<>
            <button type="button" onClick={() => step(-1, false)} disabled={!canPlay} className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200 disabled:opacity-40">Prev</button>
            <TransportRockers started={!!currentId} paused={status === 'paused'} canPlay={canPlay} onPlay={() => { if (!currentId || status === 'paused') start(); }} onPause={() => { if (currentId) start(); }} onStop={stop} />
            <button type="button" onClick={() => step(1, false)} disabled={!canPlay} className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200 disabled:opacity-40">Next</button>
            <button type="button" onClick={nextShow} disabled={!canPlay || !currentId || shows.length < 2} className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200 disabled:opacity-40">Next show</button>
            <button type="button" onClick={toggleSound} aria-pressed={soundOn} className="rounded-md border border-neutral-700 px-3 py-1.5 text-xs text-neutral-300">Door sound {soundOn ? 'on' : 'off'}</button>
            <HoldLockButton locked={locked} onToggle={() => setLocked((v) => !v)} />
            <span role="status" aria-live="polite" className="ml-2 text-xs text-neutral-400">{status === 'loading' ? 'Loading player…' : status} · {played} finished · {skipped} skipped</span>

      </>}
      fsTransport={<>
                <button type="button" onClick={() => step(-1, false)} disabled={!canPlay} className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200 disabled:opacity-40">Prev</button>
                <TransportRockers started={!!currentId} paused={status === 'paused'} canPlay={canPlay} onPlay={() => { if (!currentId || status === 'paused') start(); }} onPause={() => { if (currentId) start(); }} onStop={stop} size="sm" />
                <button type="button" onClick={() => step(1, false)} disabled={!canPlay} className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200 disabled:opacity-40">Next</button>
      </>}
      notes={<>
          {current && <p className="text-xs text-neutral-400" data-testid="classic-tv-strip">{[current.seasonLabel, `Episode ${current.n} of ${current.seasonSize}`, fmtDur(current.dur), `Show ${currentShowIdx + 1} of ${shows.length}`].filter(Boolean).join(' · ')}</p>}
          {diag !== 'players: both ready' && <p className="text-[11px] text-neutral-600" data-testid="classic-tv-diag">{diag}</p>}
          {playerError && <p role="alert" className="text-sm text-amber-300">{playerError}</p>}
          {wall.skipped > 0 && <p className="text-[11px] text-neutral-600">{wall.skipped} rows in {variant.file} were ignored (bad id, duplicate, or not embeddable).</p>}
      </>}
      side={<>
          <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-center sm:p-5">
            <p className="text-sm uppercase tracking-wider text-neutral-400">Now playing</p>
            <p className="mt-1 break-words text-2xl font-bold leading-tight text-neutral-100 sm:text-3xl">{current ? current.showTitle : 'Press Start'}</p>
            {current && <p className="mt-2 break-words text-base text-neutral-200 sm:text-lg">{current.title}</p>}
            {current && <p className="mt-2 text-sm text-neutral-400">{[current.seasonLabel, `Episode ${current.n}`, fmtDur(current.dur)].filter(Boolean).join(' · ')}</p>}
            {upNext.length > 0 && (
              <div className="mt-4 border-t border-neutral-800 pt-3">
                <p className="text-sm uppercase tracking-wider text-neutral-500">Up next</p>
                <ol className="mt-1 space-y-0.5">
                  {upNext.map((e, i) => <li key={e.id} className={`truncate text-base sm:text-lg ${i === 0 ? 'text-neutral-100' : 'text-neutral-400'}`}>{label(e)}</li>)}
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
      </>}
      drawer={(
        <div ref={qBox}
          onPointerEnter={(e) => { if (e.pointerType === 'mouse') qHover(true); }}
          onPointerLeave={(e) => { if (e.pointerType === 'mouse') qHover(false); }}
          className={`absolute inset-y-0 right-0 z-30 w-[min(26rem,92vw)] transition-transform duration-200 ease-out ${qOpen ? 'translate-x-0' : 'translate-x-full'}`}>
          <div className="absolute -left-9 top-2 hidden min-[900px]:block">
            <button type="button" onClick={qToggle} aria-expanded={qOpen} aria-controls="ctv-drawer"
              className="ck-key h-32 w-9 justify-center rounded-r-none px-0 py-2 [writing-mode:vertical-rl]">
              <span className="text-xs tracking-widest">{qOpen ? 'CLOSE ▸' : '◂ SHOWS'}</span>
            </button>
          </div>
          <aside id="ctv-drawer" aria-label="Shows and genres" aria-hidden={!qOpen}
            className={`flex h-full min-h-0 min-w-0 flex-col gap-2 rounded-l-xl border border-r-0 border-neutral-800 bg-neutral-950/90 p-3 shadow-2xl backdrop-blur-md transition-[visibility] duration-200 ${qOpen ? 'visible' : 'invisible'}`}>
            <ShowsDrawer shows={shows} filter={filter} setFilter={setFilter} detailId={detailId} setDetailId={setDetailId} currentId={currentId} currentShowId={current?.showId ?? null}
              canPlay={canPlay} resumable={resumable} onPlayShow={playShow} onPlayEpisode={playClip}
              people={variant.people} tidy={!!variant.people} newestFirst={variant.newestFirst} notes={wall.notes} />
          </aside>
        </div>
      )}
    />
  );
}
