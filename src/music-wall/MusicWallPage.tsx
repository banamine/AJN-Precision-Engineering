/* MUSIC WALL (test page, Tools menu). One YouTube player, queue, search, genre tabs, shuffle/in-order.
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
import { errorText, loadYouTubeApi, YT_BUFFERING, YT_ENDED, YT_HOST, YT_PAUSED, YT_PLAYING, type YTPlayer } from './ytPlayer';

const MAX_FAILS_IN_A_ROW = 5;
const READY_TIMEOUT_MS = 12000;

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

  const frameRef = useRef<HTMLIFrameElement>(null);
  const [diag, setDiag] = useState('player: waiting for song list');
  const playerRef = useRef<YTPlayer | null>(null);
  const readyRef = useRef(false);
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

  const playTrack = useCallback((id: string, pickIdx = 0) => {
    const t = live.current.byId.get(id); const p = playerRef.current;
    if (!t || !p || !readyRef.current) return;
    const pick = t.picks[pickIdx];
    if (!pick) return;
    stopExistingPlayback?.();
    if (pickIdx === 0) recordPlay(t);
    pickRef.current = pickIdx;
    setCurrentId(id);
    setPlayerError(null);
    p.loadVideoById(pick.vid);
  }, [stopExistingPlayback]);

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

  // attach the API to the iframe once the song list is loaded
  useEffect(() => {
    const frame = frameRef.current;
    if (!hasWall || !frame) return;
    let dead = false;
    setDiag('player: loading YouTube script…');
    const readyTimer = window.setTimeout(() => {
      if (!dead && !readyRef.current) {
        setStatus('stopped');
        setPlayerError(`The YouTube player did not become ready within ${READY_TIMEOUT_MS / 1000}s. See the diagnostics line below. Embeds may be blocked in this preview (try the published/full-window app).`);
      }
    }, READY_TIMEOUT_MS);
    loadYouTubeApi().then((YT) => {
      if (dead) return;
      setDiag('player: script loaded, attaching to frame…');
      playerRef.current = new YT.Player(frame, {
        host: YT_HOST,
        events: {
          onReady: () => { readyRef.current = true; window.clearTimeout(readyTimer); setDiag('player: ready'); setPlayerError(null); setStatus('ready'); },
          onStateChange: (e) => {
            if (e.data === YT_PLAYING) { failsRef.current = 0; setStatus('playing'); }
            else if (e.data === YT_PAUSED) setStatus('paused');
            else if (e.data === YT_BUFFERING) setStatus('buffering');
            else if (e.data === YT_ENDED) { setPlayed((n) => n + 1); step(1, true); }
          },
          onError: (e) => handleError(e.data),
        },
      });
    }).catch((e: unknown) => { if (!dead) { window.clearTimeout(readyTimer); setStatus('stopped'); setDiag('player: script failed'); setPlayerError(e instanceof Error ? e.message : String(e)); } });
    return () => { dead = true; window.clearTimeout(readyTimer); readyRef.current = false; try { playerRef.current?.destroy(); } catch { /* player already gone */ } playerRef.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasWall]);

  // keep keyboard focus off the video while the shield is on (Space/K would otherwise pause it)
  useEffect(() => { if (locked && frameRef.current && document.activeElement === frameRef.current) frameRef.current.blur(); }, [locked]);

  const current = currentId ? byId.get(currentId) : undefined;
  const idx = currentId ? order.indexOf(currentId) : -1;
  const upNext = (idx >= 0 ? order.slice(idx + 1, idx + 4) : order.slice(0, 3)).map((i) => byId.get(i)).filter((t): t is WallTrack => !!t);
  const canPlay = status !== 'loading' && !!order.length;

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

  const start = () => { if (!currentId) { const f = order[0]; if (f) playTrack(f); } else if (status === 'paused') playerRef.current?.playVideo(); else playerRef.current?.pauseVideo(); };

  if (!wall) return <p role="status" className="text-sm text-neutral-400">Loading music list…</p>;
  if (wall.error) return (
    <section className="rounded-xl border border-neutral-800 bg-neutral-950 p-5">
      <h1 className="text-lg font-semibold text-neutral-100">MUSIC WALL</h1>
      <p role="alert" className="mt-2 text-sm text-amber-300">{wall.error}</p>
    </section>
  );

  return (
    <section aria-label="Music wall" className="w-full min-w-0 max-w-full space-y-3 overflow-x-hidden">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="text-lg font-semibold text-neutral-100">MUSIC WALL</h1>
        <div className="ml-auto flex gap-1" role="group" aria-label="Play mode">
          {(['shuffle', 'order'] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m}
              className={`rounded-md border px-3 py-1 text-xs ${mode === m ? 'border-[var(--ajn-accent)] text-neutral-100' : 'border-neutral-700 text-neutral-400 hover:text-neutral-200'}`}>
              {m === 'shuffle' ? 'Shuffle' : 'In order'}
            </button>
          ))}
        </div>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-2">
          <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-neutral-800 bg-black" data-testid="music-wall-player">
            <iframe ref={frameRef} src={frameSrc} title="Music wall player" tabIndex={locked ? -1 : undefined} className="h-full w-full border-0"
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
            <ClickShield locked={locked} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => step(-1, false)} disabled={!canPlay} className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200 disabled:opacity-40">Prev</button>
            <button type="button" onClick={start} disabled={!canPlay} className="rounded-md border border-[var(--ajn-accent)] px-4 py-1.5 text-sm font-semibold text-neutral-100 disabled:opacity-40">
              {!currentId ? 'Start' : status === 'paused' ? 'Play' : 'Pause'}
            </button>
            <button type="button" onClick={() => step(1, false)} disabled={!canPlay} className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200 disabled:opacity-40">Next</button>
            <HoldLockButton locked={locked} onToggle={() => setLocked((v) => !v)} />
            <span role="status" aria-live="polite" className="ml-2 text-xs text-neutral-400">{status === 'loading' ? 'Loading player…' : status} · {played} finished this session</span>
          </div>
          <p className="text-[11px] text-neutral-600" data-testid="music-wall-diag">{diag}</p>
          {playerError && <p role="alert" className="text-sm text-amber-300">{playerError}</p>}
          <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-center">
            <p className="text-xs uppercase tracking-wider text-neutral-400">Now playing</p>
            <p className="mt-1 text-2xl sm:text-3xl font-bold text-neutral-100">{current ? `${current.artist} – ${current.title}` : 'Press Start'}</p>
            {current && <p className="mt-1 text-sm text-neutral-400">{current.genre}</p>}
            {upNext.length > 0 && <p className="mt-3 text-xs text-neutral-400"><span className="text-neutral-500">Up next: </span>{upNext.map((t) => `${t.artist} – ${t.title}`).join('  ›  ')}</p>}
          </div>
          {log.length > 0 && (
            <details className="rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-xs text-neutral-400" open>
              <summary className="cursor-pointer text-neutral-300">Playback log ({log.length})</summary>
              <ul className="mt-1 space-y-0.5">{log.map((l, i) => <li key={i}>{l.at} {l.text}</li>)}</ul>
            </details>
          )}
        </div>

        <aside className="flex min-h-0 min-w-0 flex-col gap-2 rounded-xl border border-neutral-800 bg-neutral-950 p-3">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search artist or song…" aria-label="Search songs"
            className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-sm text-neutral-100 placeholder:text-neutral-500" />
          <GenreDrawer genre={genre} items={[['All', tracks.length] as [string, number], ...genres]} onPick={setGenre} />
          <p className="text-[11px] text-neutral-500">{order.length} in queue</p>
          {!searching && letters.length > 1 && (
            <div className="flex flex-wrap gap-0.5" role="group" aria-label="Jump to letter">
              {letters.map((L) => <button key={L} type="button" onClick={() => jump(L)} className="min-w-[1.75rem] rounded border border-neutral-800 bg-neutral-900 px-1 py-1 text-xs text-neutral-200 hover:bg-neutral-800">{L}</button>)}
            </div>
          )}
          <ol ref={listRef} className="max-h-[32rem] space-y-1 overflow-y-auto pr-1" aria-label="Queue (A to Z, grouped by artist)">
            {groups.map((g, gi) => {
              const row = (id: string, indent: boolean, letter?: string) => {
                const t = byId.get(id); if (!t) return null;
                const now = id === currentId;
                return (
                  <li key={id} ref={now ? nowRow : undefined} data-letter={letter}>
                    <button type="button" onClick={() => playTrack(id)} aria-current={now}
                      className={`w-full truncate rounded-md border px-3 py-2 text-left text-sm ${indent ? 'ml-3 w-[calc(100%-0.75rem)]' : ''} ${now ? 'border-[var(--ajn-accent)] bg-amber-500/20 font-semibold text-white' : 'border-neutral-800 bg-neutral-900 text-neutral-100 hover:bg-neutral-800'}`}>
                      {indent ? t.title : <><span className={now ? 'text-amber-200' : 'text-neutral-400'}>{t.artist}</span> – {t.title}</>}
                    </button>
                  </li>
                );
              };
              const first = gi === 0 || groups[gi - 1].letter !== g.letter;
              if (g.ids.length === 1) return row(g.ids[0], false, first ? g.letter : undefined);
              const open = searching || openKeys.has(g.key);
              const hasNow = g.key === nowKey;
              return (
                <li key={g.key} data-letter={first ? g.letter : undefined}>
                  <button type="button" onClick={() => toggleKey(g.key)} aria-expanded={open}
                    className={`flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-sm font-semibold ${hasNow ? 'border-[var(--ajn-accent)] text-white' : 'border-neutral-700 text-neutral-100'} bg-neutral-800 hover:bg-neutral-700`}>
                    <span className="truncate">{g.label}</span>
                    <span className="shrink-0 text-xs font-normal text-neutral-300">{g.ids.length} <span aria-hidden>{open ? '▴' : '▾'}</span></span>
                  </button>
                  {open && <ol className="mt-1 space-y-1">{g.ids.map((id) => row(id, true))}</ol>}
                </li>
              );
            })}
            {groups.length === 0 && <li className="px-2 py-1 text-sm text-neutral-400">No songs match.</li>}
          </ol>
        </aside>
      </div>
    </section>
  );
}
