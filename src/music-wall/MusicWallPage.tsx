/* MUSIC WALL. Two YouTube players with barn-door transitions, queue, search, genre tabs, shuffle/in-order.
 * Reads public/music_wall.json (made offline by tools/music-wall/resolve.py). No fake songs: if the file is
 * missing the page says so. Unplayable videos are skipped and logged, never silently replaced. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadWall } from './data';
import { readKiosk } from './kiosk';
import { artistKey, loadRecent, recordPlay, smartOrder } from './picker';
import GenreDrawer from './GenreDrawer';
import { ClickShield, HoldLockButton } from './ShieldControls';
import { advance, buildOrder, filterTracks, genreCounts } from './queue';
import type { PlayMode, WallLoad, WallTrack } from './types';
import { errorText, YT_BUFFERING, YT_ENDED, YT_PAUSED, YT_PLAYING } from './ytPlayer';
import DoorLeaves from '../barn-doors/DoorLeaves';
import type { DoorTarget } from '../barn-doors/useDoorStage';
import { startWallClip, useDoorSoundPref, useWallDoors, WALL_MAX_FAILS_IN_A_ROW, WALL_READY_TIMEOUT_MS } from '../barn-doors/wallTemplate';

const MAX_FAILS_IN_A_ROW = WALL_MAX_FAILS_IN_A_ROW;   // door timing and these limits live in src/barn-doors/wallTemplate.ts (shared by every wall page)
const READY_TIMEOUT_MS = WALL_READY_TIMEOUT_MS;

const NO_TRACKS: WallTrack[] = [];
interface LogLine { at: string; text: string }

export default function MusicWallPage({ stopExistingPlayback }: { stopExistingPlayback?: () => void }) {
  const [wall, setWall] = useState<WallLoad | null>(null);
  const [genre, setGenre] = useState('All');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<PlayMode>('shuffle');
  const [order, setOrder] = useState<string[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'playing' | 'paused' | 'buffering' | 'stopped'>('loading');
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [log, setLog] = useState<LogLine[]>([]);
  const [played, setPlayed] = useState(0);

  const [diag, setDiag] = useState('player: waiting for song list');
  const pendingRef = useRef<string | null>(null);
  const [plateTitle, setPlateTitle] = useState('');
  const [soundOn, toggleSound] = useDoorSoundPref();
  const cb = useRef<{ lead: () => void; swapped: (t: DoorTarget) => void; backErr: (c: number, t: DoorTarget) => DoorTarget | null; frontErr: (c: number) => void; state: (n: number) => void }>({ lead: () => {}, swapped: () => {}, backErr: () => null, frontErr: () => {}, state: () => {} });
  const doors = useWallDoors({ soundOn, onLead: () => cb.current.lead(), onSwapped: (t) => cb.current.swapped(t), onBackError: (c, t) => cb.current.backErr(c, t), onFrontError: (c) => cb.current.frontErr(c), onState: (n) => cb.current.state(n) }, !!wall && !wall.error);
  const pickRef = useRef(0);
  const failsRef = useRef(0);
  const live = useRef({ order, currentId, mode, byId: new Map<string, WallTrack>(), visible: NO_TRACKS });
  const kiosk = useMemo(() => readKiosk(window.location.search, window.location.hash), []);
  const [locked, setLocked] = useState(kiosk);   // click shield: on in ?kiosk=1, off otherwise

  const tracks = wall?.tracks ?? NO_TRACKS; // stable reference: a fresh [] each render caused an update loop
  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const visible = useMemo(() => filterTracks(tracks, genre, query), [tracks, genre, query]);
  const genres = useMemo(() => genreCounts(tracks), [tracks]);
  const hasWall = !!wall && !wall.error;
  const firstVid = tracks[0]?.picks[0]?.vid;
  // same approach as the News wall: a plain youtube-nocookie iframe, then attach the API to it
  const frameSrc = useMemo(() => (firstVid ? `https://www.youtube-nocookie.com/embed/${firstVid}?enablejsapi=1&playsinline=1&rel=0${kiosk ? '&controls=0&disablekb=1&fs=0&iv_load_policy=3' : ''}&origin=${encodeURIComponent(window.location.origin)}` : ''), [firstVid, kiosk]);
  live.current = { order, currentId, mode, byId, visible };

  const addLog = useCallback((text: string) => setLog((l) => [{ at: new Date().toLocaleTimeString(), text }, ...l].slice(0, 8)), []);

  useEffect(() => { let on = true; loadWall().then((w) => { if (on) setWall(w); }); return () => { on = false; }; }, []);

  // rebuild the order when the filter or mode changes; the playing track stays first so Up next stays coherent
  useEffect(() => {
    if (!visible.length) { setOrder((o) => (o.length ? [] : o)); return; }
    // shuffle = smart shuffle (3h cooldown, no artist repeat within 8, max 2 same-genre in a row); in order = list order
    setOrder(mode === 'shuffle' ? smartOrder(visible, { firstId: live.current.currentId, recent: loadRecent() }) : buildOrder(visible.map((t) => t.id), mode, Math.random, null));
  }, [visible, mode]);

  // before Start the doors are shut and the brass plate names the first song
  useEffect(() => { if (currentId || !order[0]) return; const t = byId.get(order[0]); if (t) setPlateTitle(`${t.artist} – ${t.title}`); }, [currentId, order, byId]);

  const targetFor = useCallback((id: string, pickIdx: number): DoorTarget | null => {
    const t = live.current.byId.get(id); const pick = t?.picks[pickIdx];
    return t && pick ? { id, vid: pick.vid, title: `${t.artist} – ${t.title}`, label: 'UP NEXT', pickIdx } : null;
  }, []);

  const playTrack = useCallback((id: string, pickIdx = 0) => {
    const tg = targetFor(id, pickIdx);
    if (!tg || !doors.ready) return;
    stopExistingPlayback?.();
    setPlayerError(null);
    pendingRef.current = id;
    setPlateTitle(tg.title);
    startWallClip(doors, tg);
  }, [doors, stopExistingPlayback, targetFor]);

  const step = useCallback((dir: 1 | -1, auto: boolean) => {
    const { order: o, currentId: c, mode: m, visible: vis } = live.current;
    if (dir === 1 && m === 'shuffle' && o.length > 1 && c && o.indexOf(c) === o.length - 1) {
      // end of the shuffled list: build the next pass with the same rules (the song just played is on cooldown)
      const next = smartOrder(vis, { recent: loadRecent() });
      setOrder(next);
      if (next[0]) { if (!auto) failsRef.current = 0; playTrack(next[0]); }
      return;
    }
    const r = advance(o, c, dir, m);
    if (r.order !== o) setOrder(r.order);
    if (r.id) { if (!auto) failsRef.current = 0; playTrack(r.id); }
  }, [playTrack]);

  const handleError = useCallback((code: number) => {
    const { currentId: c, byId: map } = live.current;
    const t = c ? map.get(c) : undefined;
    const label = t ? `${t.artist} – ${t.title}` : 'track';
    if (t && pickRef.current + 1 < t.picks.length) {
      addLog(`${label}: ${errorText(code)}; trying backup ${pickRef.current + 2}/${t.picks.length}`);
      playTrack(t.id, pickRef.current + 1);
      return;
    }
    failsRef.current += 1;
    addLog(`${label}: ${errorText(code)}; skipped (no working version)`);
    if (failsRef.current >= MAX_FAILS_IN_A_ROW) {
      setStatus('stopped');
      setPlayerError(`Stopped after ${MAX_FAILS_IN_A_ROW} unplayable videos in a row. Check your connection or the resolver output.`);
      return;
    }
    step(1, true);
  }, [addLog, playTrack, step]);

  // ready / setup status from the two door players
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
  useEffect(() => { if (doors.error) setPlayerError(doors.error); }, [doors.error]);

  // callbacks the door stage calls (kept in a ref so the stage is created once)
  cb.current = {
    lead: () => { setPlayed((n) => n + 1); step(1, true); },
    swapped: (t) => {
      const tr = live.current.byId.get(t.id); pickRef.current = t.pickIdx ?? 0;
      if (tr && (t.pickIdx ?? 0) === 0) recordPlay(tr);
      setCurrentId(t.id); setPlateTitle('');
    },
    backErr: (code, t) => {
      const tr = live.current.byId.get(t.id); const label = tr ? `${tr.artist} – ${tr.title}` : 'track';
      if (tr && (t.pickIdx ?? 0) + 1 < tr.picks.length) { addLog(`${label}: ${errorText(code)}; trying backup ${(t.pickIdx ?? 0) + 2}/${tr.picks.length}`); return targetFor(t.id, (t.pickIdx ?? 0) + 1); }
      failsRef.current += 1;
      addLog(`${label}: ${errorText(code)}; skipped (no working version)`);
      if (failsRef.current >= MAX_FAILS_IN_A_ROW) { setStatus('stopped'); setPlayerError(`Stopped after ${MAX_FAILS_IN_A_ROW} unplayable videos in a row. Check your connection or the resolver output.`); return null; }
      const { order: o, mode: m } = live.current; const r = advance(o, t.id, 1, m);
      const nt = r.id ? targetFor(r.id, 0) : null; if (nt) { pendingRef.current = nt.id; setPlateTitle(nt.title); }
      return nt;
    },
    frontErr: (code) => handleError(code),
    state: (n) => {
      if (n === YT_PLAYING) { failsRef.current = 0; setStatus('playing'); }
      else if (n === YT_PAUSED) setStatus('paused');
      else if (n === YT_BUFFERING) setStatus('buffering');
      else if (n === YT_ENDED) setStatus('buffering');
    },
  };

  // keep keyboard focus off the video while the shield is on (Space/K would otherwise pause it)
  useEffect(() => { const ae = document.activeElement; if (locked && ae instanceof HTMLIFrameElement && (ae === doors.frameA.current || ae === doors.frameB.current)) ae.blur(); }, [locked, doors.frameA, doors.frameB]);

  const current = currentId ? byId.get(currentId) : undefined;
  const idx = currentId ? order.indexOf(currentId) : -1;
  const upNext = (idx >= 0 ? order.slice(idx + 1, idx + 4) : order.slice(0, 3)).map((i) => byId.get(i)).filter((t): t is WallTrack => !!t);
  const busy = doors.phase === 'CLOSING' || doors.phase === 'CLOSED' || doors.phase === 'OPENING';
  const canPlay = status !== 'loading' && !!order.length && doors.ready && !busy;

  const listIds = useMemo(() => [...order].sort((a, b) => {
    const x = byId.get(a), y = byId.get(b); if (!x || !y) return 0;
    return x.artist.localeCompare(y.artist, undefined, { sensitivity: 'base' }) || x.title.localeCompare(y.title, undefined, { sensitivity: 'base' });
  }), [order, byId]);
  const groups = useMemo(() => {
    const m = new Map<string, { key: string; label: string; letter: string; ids: string[] }>();
    for (const id of listIds) {
      const t = byId.get(id); if (!t) continue;
      const key = artistKey(t.artist) || t.artist.toLowerCase();
      let g = m.get(key);
      if (!g) { const c = t.artist.trim().charAt(0).toUpperCase(); g = { key, label: t.artist.split(',')[0].trim() || t.artist, letter: /[A-Z]/.test(c) ? c : '#', ids: [] }; m.set(key, g); }
      g.ids.push(id);
    }
    return [...m.values()];
  }, [listIds, byId]);
  const letters = useMemo(() => [...new Set(groups.map((g) => g.letter))], [groups]);
  const [openKeys, setOpenKeys] = useState<Set<string>>(() => new Set());
  const toggleKey = (k: string) => setOpenKeys((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const nowKey = currentId && byId.get(currentId) ? (artistKey(byId.get(currentId)!.artist) || byId.get(currentId)!.artist.toLowerCase()) : null;
  const listRef = useRef<HTMLOListElement | null>(null);
  const nowRow = useRef<HTMLLIElement | null>(null);
  useEffect(() => { if (nowKey) setOpenKeys((o) => (o.has(nowKey) ? o : new Set(o).add(nowKey))); }, [nowKey]);
  useEffect(() => { nowRow.current?.scrollIntoView({ block: 'nearest' }); }, [currentId, nowKey]);
  const jump = (L: string) => listRef.current?.querySelector(`[data-letter="${L}"]`)?.scrollIntoView({ block: 'start' });
  const searching = query.trim().length > 0;

  // slide-in queue drawer: hover (mouse) or tap the edge tab; Escape / outside tap closes; it never moves the video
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
  useEffect(() => { if (qOpen) nowRow.current?.scrollIntoView({ block: 'nearest' }); }, [qOpen]);

  const start = () => { if (!currentId) { const f = order[0]; if (f) playTrack(f); } else if (status === 'paused') doors.resume(); else doors.pause(); };

  if (!wall) return <p role="status" className="text-sm text-neutral-400">Loading music list…</p>;
  if (wall.error) return (
    <section className="rounded-xl border border-neutral-800 bg-neutral-950 p-5">
      <h1 className="text-lg font-semibold text-neutral-100">MUSIC WALL</h1>
      <p role="alert" className="mt-2 text-sm text-amber-300">{wall.error}</p>
    </section>
  );

  const qToggle = () => setQOpen((o) => !o);
  return (
    <section aria-label="Music wall" className="w-full min-w-0 max-w-full overflow-x-hidden">
      <div className="relative min-w-0">
        {/* wide screens: video on the left (as big as the window height allows), Now playing on the right.
            Narrow screens: stacked. The far-right strip stays free for the queue tab. */}
        <div className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-start lg:pr-12"
          style={{ '--mw-video': 'min(66%, max(24rem, calc((100dvh - 13rem) * 16 / 9)))' } as React.CSSProperties}>
          <div className="flex min-w-0 flex-col gap-2 lg:w-[var(--mw-video)] lg:shrink-0">
            <header className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-semibold text-neutral-100">MUSIC WALL</h1>
              <div className="ml-auto flex items-center gap-1" role="group" aria-label="Play mode">
                {(['shuffle', 'order'] as const).map((m) => (
                  <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m}
                    className={`rounded-md border px-3 py-1 text-xs ${mode === m ? 'border-[var(--ajn-accent)] text-neutral-100' : 'border-neutral-700 text-neutral-400 hover:text-neutral-200'}`}>
                    {m === 'shuffle' ? 'Shuffle' : 'In order'}
                  </button>
                ))}
                <span className="ml-1 lg:hidden">
                  <button type="button" onClick={qToggle} aria-expanded={qOpen} aria-controls="mw-queue-drawer"
                    className="ck-key ck-key--sm">QUEUE <span aria-hidden>{qOpen ? '▴' : '▾'}</span></button>
                </span>
              </div>
            </header>
            <div className="bd-stage relative aspect-video w-full overflow-hidden rounded-xl border border-neutral-800 bg-black" data-testid="music-wall-player">
              {(['A', 'B'] as const).map((k) => (
                <iframe key={k} ref={k === 'A' ? doors.frameA : doors.frameB} src={frameSrc} title={`Music wall player ${k}`} tabIndex={locked ? -1 : undefined}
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
              <button type="button" onClick={toggleSound} aria-pressed={soundOn} className="rounded-md border border-neutral-700 px-3 py-1.5 text-xs text-neutral-300">Door sound {soundOn ? 'on' : 'off'}</button>
              <HoldLockButton locked={locked} onToggle={() => setLocked((v) => !v)} />
              <span role="status" aria-live="polite" className="ml-2 text-xs text-neutral-400">{status === 'loading' ? 'Loading player…' : status} · {played} finished this session</span>
            </div>
            {diag !== 'players: both ready' && <p className="text-[11px] text-neutral-600" data-testid="music-wall-diag">{diag}</p>}
            {playerError && <p role="alert" className="text-sm text-amber-300">{playerError}</p>}
          </div>

          <div className="flex min-w-0 flex-col gap-2 lg:flex-1">
            <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-center sm:p-5">
              <p className="text-sm uppercase tracking-wider text-neutral-400">Now playing</p>
              <p className="mt-1 break-words text-3xl font-bold leading-tight text-neutral-100 sm:text-4xl xl:text-5xl">{current ? `${current.artist} – ${current.title}` : 'Press Start'}</p>
              {current && <p className="mt-2 text-base text-neutral-400 sm:text-lg">{current.genre}</p>}
              {upNext.length > 0 && (
                <div className="mt-4 border-t border-neutral-800 pt-3">
                  <p className="text-sm uppercase tracking-wider text-neutral-500">Up next</p>
                  <ol className="mt-1 space-y-0.5">
                    {upNext.map((t, i) => <li key={t.id} className={`truncate text-xl sm:text-2xl ${i === 0 ? 'text-neutral-100' : 'text-neutral-400'}`}>{t.artist} – {t.title}</li>)}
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

        {/* slide-in queue on the far-right edge of the page, never over the video on wide screens */}
        <div ref={qBox}
          onPointerEnter={(e) => { if (e.pointerType === 'mouse') qHover(true); }}
          onPointerLeave={(e) => { if (e.pointerType === 'mouse') qHover(false); }}
          className={`absolute inset-y-0 right-0 z-30 w-[min(26rem,92vw)] transition-transform duration-200 ease-out ${qOpen ? 'translate-x-0' : 'translate-x-full'}`}>
          <div className="absolute -left-9 top-2 hidden lg:block">
            <button type="button" onClick={qToggle} aria-expanded={qOpen} aria-controls="mw-queue-drawer"
              className="ck-key h-32 w-9 justify-center rounded-r-none px-0 py-2 [writing-mode:vertical-rl]">
              <span className="text-xs tracking-widest">{qOpen ? 'CLOSE ▸' : '◂ QUEUE'}</span>
            </button>
          </div>
          <aside id="mw-queue-drawer" aria-label="Queue" aria-hidden={!qOpen}
            className={`flex h-full min-h-0 min-w-0 flex-col gap-2 rounded-l-xl border border-r-0 border-neutral-800 bg-neutral-950/90 p-3 shadow-2xl backdrop-blur-md transition-[visibility] duration-200 ${qOpen ? 'visible' : 'invisible'}`}>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search artist or song…" aria-label="Search songs"
              className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-sm text-neutral-100 placeholder:text-neutral-500" />
            <GenreDrawer genre={genre} items={[['All', tracks.length] as [string, number], ...genres]} onPick={setGenre} />
            <p className="text-[11px] text-neutral-500">{order.length} in queue</p>
            {!searching && letters.length > 1 && (
              <div className="flex flex-wrap gap-0.5" role="group" aria-label="Jump to letter">
                {letters.map((L) => <button key={L} type="button" onClick={() => jump(L)} className="min-w-[1.6rem] rounded border border-neutral-800 bg-neutral-900 px-1 py-0.5 text-xs text-neutral-200 hover:bg-neutral-800">{L}</button>)}
              </div>
            )}
          </aside>
        </div>
      </div>
    </section>
  );
}
