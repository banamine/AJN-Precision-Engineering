/* NEWS DESK (was the Hearings wall; station id stays 'hearings'). One YouTube clip on screen at a time; barn doors swap it for the next (same engine as the Music Wall).
 * Reads /api/news-desk (new clips + verified live channels), merged with public/hearings_wall.json (made offline by tools/hearings-wall/resolve.py). No made-up clips: if the file is
 * missing or empty the page says so. A clip that will not play is skipped AND shown in the log with the reason. */
import TransportRockers from '../barn-doors/TransportRockers';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadHearings } from './data';
import { filterClips, filtersActive, NO_FILTERS, outletCounts, topicCounts, type Filters } from './filters';
import { hearingOrder, loadRecent, newestOrder, recordPlay } from './picker';
import { topicOfClip } from './topic';
import type { HearingClip, HearingsLoad, LengthFilter, PlayMode } from './types';
import { readKiosk } from '../music-wall/kiosk';
import { HoldLockButton } from '../music-wall/ShieldControls';
import { advance } from '../music-wall/queue';
import { errorText, YT_BUFFERING, YT_ENDED, YT_PAUSED, YT_PLAYING } from '../music-wall/ytPlayer';
import WallShell from '../barn-doors/WallShell';
import type { DoorTarget } from '../barn-doors/useDoorStage';
import { wallFrameSrc, startWallClip, useDoorSoundPref, useWallDoors, WALL_MAX_FAILS_IN_A_ROW, WALL_READY_TIMEOUT_MS } from '../barn-doors/wallTemplate';

const MAX_FAILS_IN_A_ROW = WALL_MAX_FAILS_IN_A_ROW;   // door timing and these limits live in src/barn-doors/wallTemplate.ts (shared by every wall page)
const READY_TIMEOUT_MS = WALL_READY_TIMEOUT_MS;
const NO_CLIPS: HearingClip[] = [];
interface LogLine { at: string; text: string }

const fmtDate = (iso: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};
const label = (c: HearingClip) => `${c.outlet} – ${c.title}`;

export default function HearingsWallPage({ stopExistingPlayback }: { stopExistingPlayback?: () => void }) {
  const [wall, setWall] = useState<HearingsLoad | null>(null);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [mode, setMode] = useState<PlayMode>('shuffle');
  const [order, setOrder] = useState<string[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'playing' | 'paused' | 'buffering' | 'stopped'>('loading');
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [log, setLog] = useState<LogLine[]>([]);
  const [played, setPlayed] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [diag, setDiag] = useState('player: waiting for clip list');
  const [plateTitle, setPlateTitle] = useState('');
  const [soundOn, toggleSound] = useDoorSoundPref();
  const cb = useRef<{ lead: () => void; swapped: (t: DoorTarget) => void; backErr: (c: number, t: DoorTarget) => DoorTarget | null; frontErr: (c: number) => void; state: (n: number) => void }>({ lead: () => {}, swapped: () => {}, backErr: () => null, frontErr: () => {}, state: () => {} });
  const doors = useWallDoors({ soundOn, onLead: () => cb.current.lead(), onSwapped: (t) => cb.current.swapped(t), onBackError: (c, t) => cb.current.backErr(c, t), onFrontError: (c) => cb.current.frontErr(c), onState: (n) => cb.current.state(n) }, !!wall && !wall.error);
  const failsRef = useRef(0);
  const kiosk = useMemo(() => readKiosk(window.location.search, window.location.hash), []);
  const [locked, setLocked] = useState(true);   // click shield: ON at every fresh load on every wall; the padlock (hold 1 s) turns it off while the page is open

  const clips = wall?.clips ?? NO_CLIPS;   // stable reference
  const byId = useMemo(() => new Map(clips.map((c) => [c.id, c])), [clips]);
  const visible = useMemo(() => filterClips(clips, filters), [clips, filters]);
  const live = useRef({ order, currentId, mode, byId, visible });
  live.current = { order, currentId, mode, byId, visible };
  const outlets = useMemo(() => outletCounts(clips), [clips]);
  const topics = useMemo(() => topicCounts(clips), [clips]);
  const newest = useMemo(() => clips.reduce<string | null>((m, c) => (c.published && (!m || c.published > m) ? c.published : m), null), [clips]);
  const hasWall = !!wall && !wall.error;
  const firstVid = clips[0]?.vid;
  const frameSrc = useMemo(() => wallFrameSrc(firstVid, kiosk, window.location.origin), [firstVid, kiosk]);

  const addLog = useCallback((text: string) => setLog((l) => [{ at: new Date().toLocaleTimeString(), text }, ...l].slice(0, 10)), []);
  useEffect(() => { let on = true; loadHearings().then((w) => { if (on) setWall(w); }); return () => { on = false; }; }, []);

  const buildOrder = useCallback((list: HearingClip[], m: PlayMode, firstId: string | null) => (
    m === 'shuffle' ? hearingOrder(list, { firstId, recent: loadRecent() }) : newestOrder(list)), []);

  // rebuild the order when the filters or mode change; the clip on air stays first so "Up next" stays coherent
  useEffect(() => {
    if (!visible.length) { setOrder((o) => (o.length ? [] : o)); return; }
    setOrder(buildOrder(visible, mode, live.current.currentId));
  }, [visible, mode, buildOrder]);

  // before Start the doors are shut and the brass plate names the first clip
  useEffect(() => { if (currentId || !order[0]) return; const c = byId.get(order[0]); if (c) setPlateTitle(label(c)); }, [currentId, order, byId]);

  const targetFor = useCallback((id: string): DoorTarget | null => {
    const c = live.current.byId.get(id);
    return c ? { id, vid: c.vid, title: label(c), label: 'UP NEXT' } : null;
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
    const { order: o, currentId: c, mode: m, visible: vis } = live.current;
    if (dir === 1 && o.length > 1 && c && o.indexOf(c) === o.length - 1) {
      // end of the list: next pass with the same rules (clips just played are on cooldown in shuffle mode)
      const next = buildOrder(vis, m, null);
      setOrder(next);
      if (next[0]) { if (!auto) failsRef.current = 0; playClip(next[0]); }
      return;
    }
    const r = advance(o, c, dir, 'order');   // the list is already shuffled/sorted: just step through it
    if (r.id) { if (!auto) failsRef.current = 0; playClip(r.id); }
  }, [buildOrder, playClip]);

  const skipLine = (id: string | null, code: number) => {
    const c = id ? live.current.byId.get(id) : undefined;
    return `${c ? label(c) : 'clip'}: skipped, ${errorText(code)}`;
  };
  const tooMany = () => {
    setStatus('stopped');
    setPlayerError(`Stopped after ${MAX_FAILS_IN_A_ROW} unplayable clips in a row. Check your connection, or re-run tools/hearings-wall/resolve.py for a fresh list.`);
  };

  const handleError = useCallback((code: number) => {
    addLog(skipLine(live.current.currentId, code));
    setSkipped((n) => n + 1);
    failsRef.current += 1;
    if (failsRef.current >= MAX_FAILS_IN_A_ROW) { tooMany(); return; }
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
    const t = window.setTimeout(() => { setStatus('stopped'); setPlayerError(`The YouTube players did not become ready within ${READY_TIMEOUT_MS / 1000}s. Embeds may be blocked in this preview (try the published/full-window app).`); }, READY_TIMEOUT_MS);
    return () => window.clearTimeout(t);
  }, [hasWall, doors.ready, doors.setupError]);
  useEffect(() => { if (doors.error) setPlayerError(doors.error.replace(/\bsong\b/g, 'clip')); }, [doors.error]);

  cb.current = {
    lead: () => { setPlayed((n) => n + 1); step(1, true); },
    swapped: (t) => { const c = live.current.byId.get(t.id); if (c && !c.live) recordPlay(c); setCurrentId(t.id); setPlateTitle(''); },
    backErr: (code, t) => {
      addLog(skipLine(t.id, code));
      setSkipped((n) => n + 1);
      failsRef.current += 1;
      if (failsRef.current >= MAX_FAILS_IN_A_ROW) { tooMany(); return null; }
      const { order: o } = live.current; const r = advance(o, t.id, 1, 'order');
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
  const upNext = (idx >= 0 ? order.slice(idx + 1, idx + 4) : order.slice(0, 3)).map((i) => byId.get(i)).filter((c): c is HearingClip => !!c);
  const busy = doors.phase === 'CLOSING' || doors.phase === 'CLOSED' || doors.phase === 'OPENING';
  const canPlay = status !== 'loading' && !!order.length && doors.ready && !busy;
  const queueIds = useMemo(() => (idx >= 0 ? order.slice(Math.max(0, idx), idx + 40) : order.slice(0, 40)), [order, idx]);

  const [qOpen, setQOpen] = useState(false);
  const qBox = useRef<HTMLDivElement>(null);
  const qTimer = useRef<number | undefined>(undefined);
  const qHover = (v: boolean) => {
    window.clearTimeout(qTimer.current);
    qTimer.current = window.setTimeout(() => {
      if (!v && qBox.current?.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement) return;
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

  const start = () => { if (!currentId) { const f = order[0]; if (f) playClip(f); } else if (status === 'paused') doors.resume(); else doors.pause(); };
  const stop = () => { failsRef.current = 0; doors.stop(); setCurrentId(null); setStatus('ready'); setPlayerError(null); };
  const toggleOutlet = (o: string) => setFilters((f) => { const n = new Set(f.offOutlets); if (n.has(o)) n.delete(o); else n.add(o); return { ...f, offOutlets: n }; });
  const setLength = (length: LengthFilter) => setFilters((f) => ({ ...f, length }));

  if (!wall) return <p role="status" className="text-sm text-neutral-400">Loading the news desk…</p>;
  if (wall.error) return (
    <section className="rounded-xl border border-neutral-800 bg-neutral-950 p-5">
      <h1 className="text-lg font-semibold text-neutral-100">NEWS DESK</h1>
      <p role="alert" className="mt-2 text-sm text-amber-300">{wall.error}</p>
    </section>
  );

  const qToggle = () => setQOpen((o) => !o);
  const chip = (on: boolean) => `rounded-md border px-2 py-1 text-xs ${on ? 'border-[var(--ajn-accent)] text-neutral-100' : 'border-neutral-700 text-neutral-500 line-through hover:text-neutral-300'}`;
  const pill = (on: boolean) => `rounded-md border px-2 py-1 text-xs ${on ? 'border-[var(--ajn-accent)] text-neutral-100' : 'border-neutral-700 text-neutral-400 hover:text-neutral-200'}`;
  return (
    <WallShell label="News desk" stageTestId="hearings-wall-player"
      header={<>
              <h1 className="text-lg font-semibold text-neutral-100">NEWS DESK</h1>
              <span className="text-xs text-neutral-500">{visible.length} items{newest ? ` · newest ${fmtDate(newest)}` : ''}</span>
              <div className="ml-auto flex items-center gap-1" role="group" aria-label="Play order">
                {(['shuffle', 'newest'] as const).map((m) => (
                  <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m} className={pill(mode === m)}>
                    {m === 'shuffle' ? 'Shuffle' : 'Newest first'}
                  </button>
                ))}
                <span className="ml-1 min-[900px]:hidden">
                  <button type="button" onClick={qToggle} aria-expanded={qOpen} aria-controls="hw-queue-drawer" className="ck-key ck-key--sm">QUEUE <span aria-hidden>{qOpen ? '▴' : '▾'}</span></button>
                </span>
              </div>
      </>}
      frames={{ refA: doors.frameA, refB: doors.frameB, front: doors.front, src: frameSrc, title: 'News desk player' }}
      doorsClosed={doors.closed || (hasWall && !currentId && doors.phase === 'IDLE')} plateTitle={plateTitle} locked={locked}
      transport={<>
              <button type="button" onClick={() => step(-1, false)} disabled={!canPlay} className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200 disabled:opacity-40">Prev</button>
              <TransportRockers started={!!currentId} paused={status === 'paused'} canPlay={canPlay} onPlay={() => { if (!currentId || status === 'paused') start(); }} onPause={() => { if (currentId) start(); }} onStop={stop} />
              <button type="button" onClick={() => step(1, false)} disabled={!canPlay} className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200 disabled:opacity-40">Next</button>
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
            {current && (() => { const pos = order.indexOf(current.id) + 1; const m = Math.floor(current.dur / 60); const sec = String(current.dur % 60).padStart(2, '0');
              return <p className="text-xs text-neutral-400" data-testid="hearings-wall-strip">{[pos > 0 ? `Clip ${pos} of ${order.length}` : 'Now playing', current.outlet, current.live ? 'LIVE' : `${m}:${sec}`, mode === 'shuffle' ? 'Shuffle' : 'Newest first'].join(' · ')}</p>; })()}
            {diag !== 'players: both ready' && <p className="text-[11px] text-neutral-600" data-testid="hearings-wall-diag">{diag}</p>}
            {playerError && <p role="alert" className="text-sm text-amber-300">{playerError}</p>}
            {!visible.length && <p role="status" className="text-sm text-amber-300">No clips match these filters. Open the queue tab and clear the filters.</p>}
            {wall.notice && <p role="status" className="text-sm text-amber-300">{wall.notice}</p>}
            {!!wall.offline?.length && <p className="text-[11px] text-neutral-600">Live channels not playing right now: {wall.offline.map((o) => o.channel).join(', ')}.</p>}
            {wall.skipped > 0 && <p className="text-[11px] text-neutral-600">{wall.skipped} rows in hearings_wall.json were ignored (bad id, over 12 minutes, or not embeddable).</p>}
      </>}
      side={<>
            <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-center sm:p-5">
              <p className="text-sm uppercase tracking-wider text-neutral-400">Now playing</p>
              <p className="mt-1 break-words text-2xl font-bold leading-tight text-neutral-100 sm:text-3xl">{current ? current.outlet : 'Press Start'}</p>
              {current && <p className="mt-2 break-words text-base text-neutral-200 sm:text-lg">{current.title}</p>}
              {current && <p className="mt-2 text-sm text-neutral-400">{[topicOfClip(current), current.region === 'CA' ? 'Canada' : current.region === 'US' ? 'United States' : '', fmtDate(current.published), current.short ? 'Short' : '', current.live ? 'LIVE' : ''].filter(Boolean).join(' · ')}</p>}
              {current?.live && <p className="mt-1 text-xs text-neutral-500">{[current.viewers ? `${current.viewers} at last check` : '', current.verified ? `checked ${current.verified}` : '', current.note ?? ''].filter(Boolean).join(' · ')}</p>}
              {upNext.length > 0 && (
                <div className="mt-4 border-t border-neutral-800 pt-3">
                  <p className="text-sm uppercase tracking-wider text-neutral-500">Up next</p>
                  <ol className="mt-1 space-y-0.5">
                    {upNext.map((c, i) => <li key={c.id} className={`truncate text-base sm:text-lg ${i === 0 ? 'text-neutral-100' : 'text-neutral-400'}`}>{label(c)}{c.live ? ' (LIVE)' : ''}</li>)}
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
            <button type="button" onClick={qToggle} aria-expanded={qOpen} aria-controls="hw-queue-drawer"
              className="ck-key h-32 w-9 justify-center rounded-r-none px-0 py-2 [writing-mode:vertical-rl]">
              <span className="text-xs tracking-widest">{qOpen ? 'CLOSE ▸' : '◂ QUEUE'}</span>
            </button>
          </div>
          <aside id="hw-queue-drawer" aria-label="Queue and filters" aria-hidden={!qOpen}
            className={`flex h-full min-h-0 min-w-0 flex-col gap-2 overflow-y-auto rounded-l-xl border border-r-0 border-neutral-800 bg-neutral-950/90 p-3 shadow-2xl backdrop-blur-md transition-[visibility] duration-200 ${qOpen ? 'visible' : 'invisible'}`}>
            <input type="search" value={filters.query} onChange={(e) => setFilters((f) => ({ ...f, query: e.target.value }))} placeholder="Search outlet or title…" aria-label="Search clips"
              className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-sm text-neutral-100 placeholder:text-neutral-500" />
            <div role="group" aria-label="Section" className="flex flex-wrap gap-1">
              {([['All', 'All'], ['live', 'Live now'], ['hearing', 'Hearings'], ['clip', 'News clips']] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={filters.section === k} onClick={() => setFilters((f) => ({ ...f, section: k }))} className={pill(filters.section === k)}>{l}</button>)}
            </div>
            <div role="group" aria-label="Country" className="flex flex-wrap gap-1">
              {([['All', 'Both countries'], ['US', 'United States'], ['CA', 'Canada']] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={filters.region === k} onClick={() => setFilters((f) => ({ ...f, region: k }))} className={pill(filters.region === k)}>{l}</button>)}
            </div>
            <div role="group" aria-label="Length" className="flex gap-1">
              {([['all', 'All'], ['clips', 'Clips'], ['shorts', 'Shorts']] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={filters.length === k} onClick={() => setLength(k)} className={pill(filters.length === k)}>{l}</button>)}
            </div>
            <div role="group" aria-label="Outlets" className="flex flex-wrap gap-1">
              {outlets.map(([o, n]) => <button key={o} type="button" aria-pressed={!filters.offOutlets.has(o)} onClick={() => toggleOutlet(o)} className={chip(!filters.offOutlets.has(o))}>{o} <span className="text-neutral-500">{n}</span></button>)}
            </div>
            <div role="group" aria-label="Topics" className="flex flex-wrap gap-1">
              {([['All', clips.length], ...topics] as Array<[string, number]>).map(([tp, n]) => <button key={tp} type="button" aria-pressed={filters.topic === tp} onClick={() => setFilters((f) => ({ ...f, topic: tp }))} className={pill(filters.topic === tp)}>{tp} <span className="text-neutral-500">{n}</span></button>)}
            </div>
            <p className="flex items-center justify-between text-[11px] text-neutral-500"><span>{order.length} in queue</span>
              {filtersActive(filters) && <button type="button" onClick={() => setFilters(NO_FILTERS)} className="rounded border border-neutral-700 px-2 py-0.5 text-[11px] text-neutral-300 hover:text-neutral-100">Clear filters</button>}</p>
            <ol className="min-h-0 flex-1 space-y-0.5 overflow-y-auto text-sm">
              {queueIds.map((id) => { const c = byId.get(id); if (!c) return null; const now = id === currentId; return (
                <li key={id}><button type="button" disabled={!canPlay || now} onClick={() => playClip(id)}
                  className={`w-full truncate rounded px-2 py-1 text-left ${now ? 'bg-neutral-800 text-neutral-100' : 'text-neutral-300 hover:bg-neutral-900 disabled:opacity-50'}`}>{label(c)}{c.live ? ' (LIVE)' : ''}{c.short && !c.live && <span className="ml-1.5 rounded border border-neutral-700 px-1 text-[10px] uppercase text-neutral-400">Short</span>}</button></li>
              ); })}
            </ol>
          </aside>
        </div>
      )}
    />
  );
}
