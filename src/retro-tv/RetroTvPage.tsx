/* RETRO TV. One YouTube clip on screen at a time, swapped behind barn doors: the same wall template as the Music Wall, Hearings and
 * Classic TV (src/barn-doors/wallTemplate.ts), with the same slide-in drawer, door sound switch and click shield.
 * Pick a decade (1950s to 2010s) and a category in the drawer; the channel plays its clips in a shuffled order.
 * Reads public/retro_tv.json (made by tools/retro-tv/from_csv.py). No made-up clips: if the file is missing or empty the page says so.
 * A clip that will not play is skipped AND shown in the log with the reason. */
import TransportRockers from '../barn-doors/TransportRockers';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadRetroTv } from './data';
import { shuffled } from './order';
import RetroDrawer from './RetroDrawer';
import { KIND_LABEL, type DecadeId, type KindId, type RetroChannel, type RetroClip, type RetroLoad } from './types';
import { readKiosk } from '../music-wall/kiosk';
import { HoldLockButton } from '../music-wall/ShieldControls';
import { advance } from '../music-wall/queue';
import { errorText, YT_BUFFERING, YT_ENDED, YT_PAUSED, YT_PLAYING } from '../music-wall/ytPlayer';
import WallShell from '../barn-doors/WallShell';
import type { DoorTarget } from '../barn-doors/useDoorStage';
import { wallFrameSrc, startWallClip, useDoorSoundPref, useWallDoors, WALL_READY_TIMEOUT_MS } from '../barn-doors/wallTemplate';

/** the list is not checked clip by clip, so some ids are dead: allow a few more in a row than the other walls before stopping with an error */
const MAX_FAILS = 8;
interface LogLine { at: string; text: string }
interface Chan { ch: RetroChannel; order: string[]; byId: Map<string, RetroClip> }
const label = (c: RetroClip) => c.title;
const btn = 'rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200 disabled:opacity-40';

export default function RetroTvPage({ stopExistingPlayback }: { stopExistingPlayback?: () => void }) {
  const [data, setData] = useState<RetroLoad | null>(null);
  const [decadeId, setDecadeId] = useState<DecadeId | null>(null);
  const [kind, setKind] = useState<KindId>('mix');
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'playing' | 'paused' | 'buffering' | 'stopped'>('loading');
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [log, setLog] = useState<LogLine[]>([]);
  const [played, setPlayed] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [plateTitle, setPlateTitle] = useState('');
  // slide-in drawer: hover (mouse) or tap the edge tab; Escape / outside tap closes; it never moves the video (same as Classic TV)
  const [qOpen, setQOpen] = useState(false);
  const qBox = useRef<HTMLDivElement>(null);
  const qTimer = useRef<number | undefined>(undefined);
  const qHover = (v: boolean) => { window.clearTimeout(qTimer.current); qTimer.current = window.setTimeout(() => setQOpen(v), v ? 80 : 400); };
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
  const cb = useRef<{ lead: () => void; swapped: (t: DoorTarget) => void; backErr: (c: number, t: DoorTarget) => DoorTarget | null; frontErr: (c: number) => void; state: (n: number) => void }>({ lead: () => {}, swapped: () => {}, backErr: () => null, frontErr: () => {}, state: () => {} });
  const hasWall = !!data && !data.error;
  const doors = useWallDoors({ soundOn, onLead: () => cb.current.lead(), onSwapped: (t) => cb.current.swapped(t), onBackError: (c, t) => cb.current.backErr(c, t), onFrontError: (c) => cb.current.frontErr(c), onState: (n) => cb.current.state(n) }, hasWall);
  const failsRef = useRef(0);
  const kiosk = useMemo(() => readKiosk(window.location.search, window.location.hash), []);
  const [locked, setLocked] = useState(true);   // click shield: ON at every fresh load on every wall; the padlock (hold 1 s) turns it off while the page is open
  const seed = useRef(Date.now());
  const cache = useRef(new Map<string, Chan>());
  const resume = useRef(new Map<string, string>());   // channel id -> clip last on air, so coming back carries on with the next one

  const decades = data?.decades ?? [];
  const decade = decades.find((d) => d.id === decadeId);
  const channel = decade?.channels.find((c) => c.kind === kind) ?? decade?.channels[0];
  const chanOf = useCallback((ch: RetroChannel): Chan => {
    let c = cache.current.get(ch.id);
    if (!c) { c = { ch, order: shuffled(ch.clips.map((x) => x.vid), seed.current + ch.id.length), byId: new Map(ch.clips.map((x) => [x.vid, x])) }; cache.current.set(ch.id, c); }
    return c;
  }, []);
  const cd = channel ? chanOf(channel) : null;
  const live = useRef<{ cd: Chan | null; currentId: string | null }>({ cd: null, currentId: null });
  live.current = { cd, currentId };

  const startIdOf = useCallback((c: Chan): string | null => {
    const last = resume.current.get(c.ch.id); const i = last ? c.order.indexOf(last) : -1;
    return c.order[i >= 0 ? (i + 1) % c.order.length : 0] ?? null;
  }, []);
  const startId = useMemo(() => (cd ? startIdOf(cd) : null), [cd, startIdOf]);
  const frameSrc = useMemo(() => wallFrameSrc(startId ? cd?.byId.get(startId)?.vid : undefined, kiosk, window.location.origin), [startId, cd, kiosk]);   // eslint-disable-line react-hooks/exhaustive-deps

  const addLog = useCallback((text: string) => setLog((l) => [{ at: new Date().toLocaleTimeString(), text }, ...l].slice(0, 10)), []);
  useEffect(() => { let on = true; loadRetroTv().then((d) => { if (on) { setData(d); const last = d.decades[d.decades.length - 1]; setDecadeId(last?.id ?? null); } }); return () => { on = false; }; }, []);
  useEffect(() => { if (currentId || !startId || !cd) return; const c = cd.byId.get(startId); if (c) setPlateTitle(label(c)); }, [currentId, startId, cd]);

  const targetFor = useCallback((id: string, c: Chan | null = live.current.cd): DoorTarget | null => {
    const e = c?.byId.get(id);
    return e ? { id, vid: e.vid, title: label(e), label: 'UP NEXT' } : null;
  }, []);
  const playClip = useCallback((id: string, c: Chan | null = live.current.cd) => {
    const tg = targetFor(id, c);
    if (!tg || !doors.ready) return;
    stopExistingPlayback?.();
    setPlayerError(null); setPlateTitle(tg.title);
    startWallClip(doors, tg);
  }, [doors, stopExistingPlayback, targetFor]);
  const step = useCallback((dir: 1 | -1, auto: boolean) => {
    const c = live.current.cd; if (!c) return;
    const r = advance(c.order, live.current.currentId, dir, 'order');
    if (r.id) { if (!auto) failsRef.current = 0; playClip(r.id, c); }
  }, [playClip]);

  const tooMany = () => { setStatus('stopped'); setPlayerError(`Stopped after ${MAX_FAILS} unplayable clips in a row. Check your connection, or rebuild the list with tools/retro-tv/from_csv.py.`); };
  const skipLine = (id: string | null, code: number) => { const e = id ? live.current.cd?.byId.get(id) : undefined; return `${e ? label(e) : 'clip'}: skipped, ${errorText(code)}`; };
  const handleError = useCallback((code: number) => {
    addLog(skipLine(live.current.currentId, code)); setSkipped((n) => n + 1);
    failsRef.current += 1;
    if (failsRef.current >= MAX_FAILS) { tooMany(); return; }
    step(1, true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addLog, step]);

  useEffect(() => {
    if (doors.setupError) { setStatus('stopped'); setPlayerError(doors.setupError); }
    else if (doors.ready) { setPlayerError(null); setStatus((s) => (s === 'loading' ? 'ready' : s)); }
  }, [doors.ready, doors.setupError]);
  useEffect(() => {
    if (!hasWall || doors.ready || doors.setupError) return;
    const t = window.setTimeout(() => { setStatus('stopped'); setPlayerError(`The YouTube players did not become ready within ${WALL_READY_TIMEOUT_MS / 1000}s. Embeds may be blocked in this preview (try the published/full-window app).`); }, WALL_READY_TIMEOUT_MS);
    return () => window.clearTimeout(t);
  }, [hasWall, doors.ready, doors.setupError]);
  useEffect(() => { if (doors.error) setPlayerError(doors.error.replace(/\bsong\b/g, 'clip')); }, [doors.error]);

  cb.current = {
    lead: () => { setPlayed((n) => n + 1); step(1, true); },
    swapped: (t) => { const c = live.current.cd; if (c) resume.current.set(c.ch.id, t.id); setCurrentId(t.id); setPlateTitle(''); },
    backErr: (code, t) => {
      addLog(skipLine(t.id, code)); setSkipped((n) => n + 1);
      failsRef.current += 1;
      if (failsRef.current >= MAX_FAILS) { tooMany(); return null; }
      const c = live.current.cd; const r = c ? advance(c.order, t.id, 1, 'order') : { id: null };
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

  const busy = doors.phase === 'CLOSING' || doors.phase === 'CLOSED' || doors.phase === 'OPENING';
  const canPlay = status !== 'loading' && !!cd?.order.length && doors.ready && !busy;
  const current = currentId ? cd?.byId.get(currentId) : undefined;
  const idx = cd && currentId ? cd.order.indexOf(currentId) : -1;
  const upNext = cd ? (idx >= 0 ? cd.order.slice(idx + 1, idx + 4) : startId ? [startId] : []).map((i) => cd.byId.get(i)).filter((e): e is RetroClip => !!e) : [];

  const start = () => { if (!currentId) { if (startId) playClip(startId); } else if (status === 'paused') doors.resume(); else doors.pause(); };
  const stop = () => { failsRef.current = 0; doors.stop(); setCurrentId(null); setStatus('ready'); setPlayerError(null); };
  // pick a decade / category: before anything has played it only changes the plate; while playing it goes through the doors at once
  const pick = (d: DecadeId, k: KindId) => {
    const dec = decades.find((x) => x.id === d); const ch = dec?.channels.find((c) => c.kind === k) ?? dec?.channels[0]; if (!dec || !ch) return;
    setDecadeId(d); setKind(ch.kind); setQOpen(false);
    if (currentId) { const c = chanOf(ch); live.current = { cd: c, currentId }; failsRef.current = 0; const id = startIdOf(c); if (id) playClip(id, c); }
  };
  const stepDecade = (dir: 1 | -1) => { const i = decades.findIndex((d) => d.id === decadeId); const n = decades[(i + dir + decades.length) % decades.length]; if (n) pick(n.id, kind); };

  if (!data) return <p role="status" className="text-sm text-neutral-400">Loading Retro TV…</p>;
  if (data.error) return (
    <section className="rounded-xl border border-neutral-800 bg-neutral-950 p-5" data-testid="retro-tv">
      <h1 className="text-lg font-semibold text-neutral-100">RETRO TV</h1>
      <p role="alert" className="mt-2 text-sm text-amber-300">{data.error}</p>
    </section>
  );

  const total = decades.reduce((n, d) => n + d.channels.filter((c) => c.kind !== 'mix').reduce((m, c) => m + c.clips.length, 0), 0);
  const chanName = channel ? `${decadeId} · ${KIND_LABEL[channel.kind]}` : '';
  return (
    <WallShell label="Retro TV" stageTestId="retro-tv-player"
      header={<>
        <h1 className="text-lg font-semibold text-neutral-100" data-testid="retro-tv">RETRO TV</h1>
        <span className="text-xs text-neutral-500">{decades.length} decades · {total} clips</span>
        <span className="ml-auto min-[900px]:hidden"><button type="button" onClick={qToggle} aria-expanded={qOpen} aria-controls="rtv-drawer" className="ck-key ck-key--sm">CHANNELS <span aria-hidden>{qOpen ? '▴' : '▾'}</span></button></span>
      </>}
      frames={{ refA: doors.frameA, refB: doors.frameB, front: doors.front, src: frameSrc, title: 'Retro TV player' }}
      doorsClosed={doors.closed || (hasWall && !currentId && doors.phase === 'IDLE')} plateTitle={plateTitle} locked={locked}
      transport={<>
        <button type="button" onClick={() => step(-1, false)} disabled={!canPlay} className={btn}>Prev</button>
        <TransportRockers started={!!currentId} paused={status === 'paused'} canPlay={canPlay} onPlay={() => { if (!currentId || status === 'paused') start(); }} onPause={() => { if (currentId) start(); }} onStop={stop} playTestId="retro-start" />
        <button type="button" onClick={() => step(1, false)} disabled={!canPlay} data-testid="retro-next" className={btn}>Next</button>
        <button type="button" onClick={() => stepDecade(-1)} disabled={decades.length < 2} data-testid="retro-decade-prev" className={btn}>◂ Decade</button>
        <button type="button" onClick={() => stepDecade(1)} disabled={decades.length < 2} data-testid="retro-decade-next" className={btn}>Decade ▸</button>
        <button type="button" onClick={toggleSound} aria-pressed={soundOn} className="rounded-md border border-neutral-700 px-3 py-1.5 text-xs text-neutral-300">Door sound {soundOn ? 'on' : 'off'}</button>
        <HoldLockButton locked={locked} onToggle={() => setLocked((v) => !v)} />
        <span role="status" aria-live="polite" className="ml-2 text-xs text-neutral-400">{status === 'loading' ? 'Loading player…' : status} · {played} finished · {skipped} skipped</span>
      </>}
      fsTransport={<>
        <button type="button" onClick={() => step(-1, false)} disabled={!canPlay} className={btn}>Prev</button>
        <TransportRockers started={!!currentId} paused={status === 'paused'} canPlay={canPlay} onPlay={() => { if (!currentId || status === 'paused') start(); }} onPause={() => { if (currentId) start(); }} onStop={stop} size="sm" />
        <button type="button" onClick={() => step(1, false)} disabled={!canPlay} className={btn}>Next</button>
      </>}
      notes={<>
        {current && <p className="text-xs text-neutral-400" data-testid="retro-strip">{chanName} · clip {idx + 1} of {cd?.order.length}</p>}
        {playerError && <p role="alert" className="text-sm text-amber-300">{playerError}</p>}
        {data.skipped > 0 && <p className="text-[11px] text-neutral-600">{data.skipped} rows in retro_tv.json were ignored (bad id or duplicate).</p>}
      </>}
      side={<>
        <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-center sm:p-5">
          <p className="text-sm uppercase tracking-wider text-neutral-400">Now playing</p>
          <p className="mt-1 break-words text-2xl font-bold leading-tight text-neutral-100 sm:text-3xl" data-testid="retro-now">{current ? current.title : 'Press Start'}</p>
          <p className="mt-2 text-sm text-neutral-400">{chanName}</p>
          {upNext.length > 0 && (
            <div className="mt-4 border-t border-neutral-800 pt-3">
              <p className="text-sm uppercase tracking-wider text-neutral-500">Up next</p>
              <ol className="mt-1 space-y-0.5">{upNext.map((e, i) => <li key={e.vid} className={`truncate text-base sm:text-lg ${i === 0 ? 'text-neutral-100' : 'text-neutral-400'}`}>{label(e)}</li>)}</ol>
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
            <button type="button" onClick={qToggle} aria-expanded={qOpen} aria-controls="rtv-drawer" className="ck-key h-32 w-9 justify-center rounded-r-none px-0 py-2 [writing-mode:vertical-rl]">
              <span className="text-xs tracking-widest">{qOpen ? 'CLOSE ▸' : '◂ CHANNELS'}</span>
            </button>
          </div>
          <aside id="rtv-drawer" aria-label="Decades and categories" aria-hidden={!qOpen}
            className={`flex h-full min-h-0 min-w-0 flex-col gap-2 rounded-l-xl border border-r-0 border-neutral-800 bg-neutral-950/90 p-3 shadow-2xl backdrop-blur-md transition-[visibility] duration-200 ${qOpen ? 'visible' : 'invisible'}`}>
            {decadeId && <RetroDrawer decades={decades} decadeId={decadeId} kind={channel?.kind ?? kind} onPick={pick} />}
          </aside>
        </div>
      )}
    />
  );
}
