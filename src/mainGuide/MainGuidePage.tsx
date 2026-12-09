/* MAIN GUIDE VIEW. A separate, lazy-loaded EPG page (Pluto-style layout, AJN data). The existing TV Guide is untouched.
 * Real data only: /api/schedule through the shared loader. LIVE rows never show invented times, AJN LOOP rows say they are
 * AJN replay schedules, end-caps come from each row's real last program, and every failure is shown as a plain error state.
 * Playback goes through the app's single player (onSelectProgram). The player box here is a shell over that one player;
 * it never creates a second <video>. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import type { Destination, NowPlayingMedia, PlayProgramCallback, ScheduleChannel } from '../types';
import { loadSchedule } from '../guide/loadSchedule';
import { getCachedSchedule, isStale } from '../guide/scheduleCache';
import { mediaTypeFor, programPath, tuneIn } from '../guide/liveTune';
import { localHours } from '../guide/groupProgramsForGrid';
import { computeRowWindow } from '../guide/virtualRows';
import { bufferGaugeMetadata } from '../utils/bufferGauge';
import { matchesTitle, bookmarkId, loadWatchLater, saveWatchLater, addWatchLater, removeWatchLater, isInWatchLater, type WatchLaterItem } from '../guide/guideTools';
import {
  WINDOW_MIN, STEP_MIN, buildRows, canScrubLater, cellAt, cellLabel, followStartMin, formatClock, formatRange, formatRemaining, groupCounts, maxEndMin,
  nowMinutes, progressPct, scrubStart, searchRows, showsEndCap, visibleCells,
  type Cell, type GuideRowModel,
} from './model';
import { clampPipPos } from '../utils/avSyncPip';
import { setReturnToGuide } from './returnFlag';
import { FAV_GROUP, GUIDE_TAB_IDS, favId, isGuideTab, readFavs, readLast, toggleFav, writeLast, type GuideTab } from './prefs';
import { ChannelIcon } from './ChannelIcon';
import { WallsStrip, openWall, wallForChannel } from './WallsStrip';
import './mainGuide.css';

interface Props {
  onSelectProgram: PlayProgramCallback;
  onNavigate: (dest: Destination) => void;
  nowPlaying: NowPlayingMedia | null;
  active?: boolean;
}

type TabId = GuideTab | 'pages';
const TABS: { id: TabId; label: string }[] = [
  { id: 'live-tv', label: 'Live TV' }, { id: 'cable-tv', label: 'Cable TV' }, { id: 'classic-tv', label: 'Classic TV' },
  { id: 'movies-classics-vault', label: 'Movies' }, { id: 'old-british-tv', label: 'British TV' }, { id: 'science-documentaries', label: 'Documentaries' },
  { id: 'audio-podcasts', label: 'Audio & Podcasts' }, { id: 'ajn-archive-special-feeds', label: 'AJN Feeds' }, { id: 'pages', label: 'AJN Pages' },
];
const PAGE_LINKS: { dest: Destination; label: string; text: string }[] = [
  { dest: 'on-air', label: 'On Air', text: 'Daily podcasts and live radio as a broadcast frame' },
  { dest: 'music-wall', label: 'Music Wall', text: 'YouTube favorites, shuffle and search' },
  { dest: 'hearings', label: 'Hearings Wall', text: 'Capitol Hill hearing clips, shuffled' },
  { dest: 'classic-tv', label: 'Classic TV page', text: 'Classic TV shows, season by season' },
];
type PlainTab = Exclude<TabId, 'pages'>;
interface StartPin { tab: PlainTab; channelId: string; name: string }
const START_KEY = 'ajn.mainGuide.start.v1';
const PIP_KEY = 'ajn.mainGuide.pip.v1';
// Browser storage can be missing or throw; the pin and the box position are conveniences, never required.
function readStart(): StartPin | null {
  try {
    const raw = localStorage.getItem(START_KEY); if (!raw) return null;
    const p = JSON.parse(raw) as Partial<StartPin>;
    if (isGuideTab(p.tab) && typeof p.channelId === 'string' && typeof p.name === 'string') return { tab: p.tab, channelId: p.channelId, name: p.name };
  } catch { /* unreadable pin: start normally */ }
  return null;
}
function writeStart(p: StartPin | null): void {
  try { if (p) localStorage.setItem(START_KEY, JSON.stringify(p)); else localStorage.removeItem(START_KEY); } catch { /* not saved this visit only */ }
}
type Pos = { x: number; y: number };
function readPipPos(bucket: string): Pos | null {
  try {
    const raw = localStorage.getItem(`${PIP_KEY}.${bucket}`); if (!raw) return null;
    const p = JSON.parse(raw) as Partial<Pos>;
    return typeof p.x === 'number' && typeof p.y === 'number' && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : null;
  } catch { return null; }
}
function writePipPos(bucket: string, p: Pos): void { try { localStorage.setItem(`${PIP_KEY}.${bucket}`, JSON.stringify(p)); } catch { /* position lasts this visit */ } }
const COL_DESKTOP = 168, COL_PHONE = 72;
const ROW_DESKTOP = 98, ROW_PHONE = 190;
const OVERSCAN = 6;

type LoadState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; channels: ScheduleChannel[] };

function usePhone(): boolean {
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}

function tzLabel(): string {
  const part = new Date().toLocaleTimeString([], { timeZoneName: 'short' }).split(' ').pop();
  return part && part.length <= 6 ? part : 'Local';
}

function Badges({ row }: { row: GuideRowModel }) {
  const { parsed } = row;
  return (
    <div className="mg-badges">
      {row.kind === 'LIVE' && <span className="mg-badge live"><span className="mg-dot" aria-hidden="true" />Live</span>}
      {row.kind === 'GUIDE' && <span className="mg-badge">Guide</span>}
      {row.kind === 'AJN LOOP' && <span className="mg-badge amber" title="AJN replay schedule, not the original air time.">AJN schedule</span>}
      {parsed.quality && <span className="mg-badge">{parsed.quality}</span>}
      {parsed.geoBlocked && <span className="mg-badge rose">Geo-blocked</span>}
      {parsed.not247 && <span className="mg-badge amber">Not 24/7</span>}
    </div>
  );
}

function ChannelCell({ row, fav, onFav }: { row: GuideRowModel; fav: boolean; onFav: () => void }) {
  return (
    <div className="mg-chan" role="rowheader">
      <button type="button" className={`mg-star${fav ? ' is-on' : ''}`} aria-pressed={fav} aria-label={fav ? `Remove ${row.parsed.clean} from favorites` : `Add ${row.parsed.clean} to favorites`} title={fav ? 'Favorite. Click to remove' : 'Add to favorites'} onClick={onFav}>{fav ? '★' : '☆'}</button>
      <div className="mg-chan-top">
        <div className="mg-logo" aria-hidden="true"><ChannelIcon channel={row.channel} initials={row.parsed.initials} /></div>
        <div className="mg-name">{row.parsed.clean}</div>
      </div>
      <Badges row={row} />
    </div>
  );
}

export default function MainGuidePage({ onSelectProgram, onNavigate, nowPlaying, active = true }: Props) {
  const phone = usePhone();
  const [startPin, setStartPin] = useState<StartPin | null>(() => readStart());
  const [tab, setTab] = useState<TabId>(() => readStart()?.tab ?? readLast()?.tab ?? 'cable-tv');
  const [favs, setFavs] = useState<string[]>(() => readFavs());
  const [watchList, setWatchList] = useState<WatchLaterItem[]>(() => loadWatchLater());
  // a channel to scroll to once its guide has loaded (the start pin on open, or "Go to start")
  const pendingScroll = useRef<StartPin | null>(readStart());
  const [scrollTick, setScrollTick] = useState(0);
  const [loads, setLoads] = useState<Partial<Record<TabId, LoadState>>>({});
  // reopen on the last group viewed, unless a start channel is pinned (that always opens on All)
  const [group, setGroup] = useState<string>(() => { const l = readLast(); return !readStart() && l ? l.group : 'All'; });
  const [panStart, setPanStart] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpQuery, setJumpQuery] = useState('');
  const [drawer, setDrawer] = useState<{ row: GuideRowModel; cell: Cell | null } | null>(null);
  const [help, setHelp] = useState(false);
  const [pip, setPip] = useState<'open' | 'min' | 'closed'>(() => (typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches ? 'min' : 'open'));
  const [muted, setMuted] = useState(false);
  const [pipPos, setPipPos] = useState<Pos | null>(() => readPipPos(typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches ? 'phone' : 'desktop'));
  const [resizeTick, setResizeTick] = useState(0);
  const pipRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const lastPos = useRef<Pos | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState({ w: 960, h: 480 });
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const toastTimer = useRef<number | null>(null);

  const say = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);
  useEffect(() => () => { if (toastTimer.current !== null) window.clearTimeout(toastTimer.current); }, []);

  useEffect(() => { if (!active) return; const id = window.setInterval(() => setNowMs(Date.now()), 30_000); return () => window.clearInterval(id); }, [active]);

  const load = useCallback((id: Exclude<TabId, 'pages'>) => {
    setLoads((m) => ({ ...m, [id]: { status: 'loading' } }));
    loadSchedule(id)
      .then((channels) => setLoads((m) => ({ ...m, [id]: { status: 'ready', channels } })))
      .catch((e: unknown) => setLoads((m) => ({ ...m, [id]: { status: 'error', message: e instanceof Error ? e.message : String(e) } })));
  }, []);
  useEffect(() => { if (active && tab !== 'pages' && !loads[tab]) load(tab); }, [active, tab, loads, load]);

  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => setViewport((v) => (v.w === el.clientWidth && v.h === el.clientHeight ? v : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [loads[tab]?.status, tab, phone]);

  const state = tab === 'pages' ? undefined : loads[tab];
  const allRows = useMemo(() => (state?.status === 'ready' ? buildRows(tab, state.channels, nowMs) : []), [state, tab, nowMs]);
  const groups = useMemo(() => groupCounts(allRows), [allRows]);
  const isFav = useCallback((r: GuideRowModel) => favs.includes(favId(tab, r.channel.id)), [favs, tab]);
  const favCount = useMemo(() => allRows.filter(isFav).length, [allRows, isFav]);
  const MY_LIST_GROUP = '★ My List';
  const hasBookmark = useCallback((r: GuideRowModel) => {
    return r.channel.programs.some((p) => isInWatchLater(watchList, bookmarkId(tab, r.channel.id, p.id)));
  }, [watchList, tab]);
  const myListCount = useMemo(() => allRows.filter(hasBookmark).length, [allRows, hasBookmark]);

  const rows = useMemo(() => {
    if (group === FAV_GROUP) return allRows.filter(isFav);
    if (group === MY_LIST_GROUP) return allRows.filter(hasBookmark);
    const base = group === 'All' ? allRows : allRows.filter((r) => r.channel.group === group);
    // favorites first inside All; the rest keep their order
    return group === 'All' && favCount > 0 ? [...base.filter(isFav), ...base.filter((r) => !isFav(r))] : base;
  }, [allRows, group, isFav, favCount, hasBookmark]);
  const nowMin = nowMinutes(nowMs);
  const nowHour = nowMin / 60;
  const maxEnd = useMemo(() => maxEndMin(rows), [rows]);
  const start = panStart ?? followStartMin(nowMin);
  const colW = phone ? COL_PHONE : COL_DESKTOP;
  const ppm = Math.max(2.4, (viewport.w - colW) / WINDOW_MIN);
  const rowH = phone ? ROW_PHONE : ROW_DESKTOP;
  const heights = useMemo(() => rows.map(() => rowH), [rows, rowH]);
  const win = computeRowWindow({ heights, scrollTop, viewportHeight: viewport.h, overscan: OVERSCAN });
  const cacheEntry = tab === 'pages' ? undefined : getCachedSchedule(tab);
  const stale = cacheEntry ? isStale(cacheEntry, nowMs) : false;

  useEffect(() => {
    const p = pendingScroll.current;
    if (!p || p.tab !== tab || state?.status !== 'ready' || group !== 'All') return;
    pendingScroll.current = null;
    const i = rows.findIndex((r) => r.channel.id === p.channelId);
    if (i < 0) { say(`Start channel "${p.name}" is not in this guide right now`); return; }
    window.setTimeout(() => viewportRef.current?.scrollTo({ top: i * rowH }), 0);
  }, [tab, state, group, rows, rowH, scrollTick, say]);

  const pinStart = (r: GuideRowModel) => {
    if (tab === 'pages') return;
    if (startPin && startPin.channelId === r.channel.id && startPin.tab === tab) { writeStart(null); setStartPin(null); say('Start channel cleared'); return; }
    const pin: StartPin = { tab, channelId: r.channel.id, name: r.parsed.clean };
    writeStart(pin); setStartPin(pin); say(`Guide will start on ${pin.name} (saved in this browser)`);
  };
  const flipFav = (r: GuideRowModel) => {
    if (tab === 'pages') return;
    const id = favId(tab, r.channel.id);
    const was = favs.includes(id);
    setFavs(toggleFav(id));
    say(was ? `Removed ${r.parsed.clean} from favorites` : `Added ${r.parsed.clean} to favorites (saved in this browser)`);
  };
  useEffect(() => { writeLast({ tab, group }); }, [tab, group]);
  useEffect(() => { // a remembered group that no longer exists (or an emptied favorites list) falls back to All
    if (state?.status !== 'ready' || group === 'All') return;
    const ok = group === FAV_GROUP ? favCount > 0 : groups.some((g) => g.group === group);
    if (!ok) setGroup('All');
  }, [state, group, groups, favCount]);
  const clearStart = () => { writeStart(null); setStartPin(null); say('Start channel cleared'); };
  const goStart = () => {
    if (!startPin) return;
    setJumpOpen(false); pendingScroll.current = startPin; setGroup('All'); setPanStart(null);
    if (tab !== startPin.tab) { setTab(startPin.tab); setScrollTop(0); } else setScrollTick((n) => n + 1);
  };

  const switchTab = (id: TabId) => { setTab(id); setGroup('All'); setPanStart(null); setScrollTop(0); if (viewportRef.current) viewportRef.current.scrollTop = 0; };
  const scrub = (delta: number) => setPanStart(scrubStart(start, delta, maxEnd));
  const goNow = () => setPanStart(null);

  const tune = (row: GuideRowModel, cell: Cell | null, fromStart = false) => {
    const program = cell?.program ?? row.channel.programs[0];
    if (!program) { say('Nothing scheduled to play on this channel'); return; }
    const basePath = programPath(program);
    if (!basePath) { say('This program has no playable source'); return; }
    const onAir = row.kind === 'LIVE' || (cell !== null && cell.startMin <= nowMin && cell.endMin > nowMin);
    const { sHour, eHour } = localHours(program, nowMs);
    const t = onAir && !fromStart ? tuneIn(program, sHour, eHour, nowHour, nowMs) : { path: basePath, startAtSeconds: undefined };
    const meta = program.metadata as Record<string, unknown> | undefined;
    setPip('open'); // tuning brings the player box back so the picture is visible
    onSelectProgram(
      t.path, program.title, row.channel.name, mediaTypeFor(program, row.channel, program.guideId || tab), row.channel.id, program.guideId, program.id,
      program.sourceId ?? (meta?.sourceId as string | undefined), program.assetId ?? (meta?.assetId as string | undefined), t.startAtSeconds, bufferGaugeMetadata(program.metadata),
    );
  };

  const openDetails = (row: GuideRowModel, cell: Cell | null, trigger?: HTMLElement | null) => { returnFocus.current = trigger ?? (document.activeElement as HTMLElement | null); setDrawer({ row, cell }); };
  const closeDetails = () => { setDrawer(null); window.setTimeout(() => returnFocus.current?.focus?.(), 0); };

  // [ and ] (and the box's channel buttons) step to the previous / next channel in the list being shown
  const stepChannel = (dir: 1 | -1) => {
    if (rows.length === 0) { say('No channels to step through'); return; }
    const cur = rows.findIndex((r) => r.channel.id === nowPlaying?.channelId);
    const i = cur < 0 ? (dir === 1 ? 0 : rows.length - 1) : (cur + dir + rows.length) % rows.length;
    const row = rows[i];
    tune(row, cellAt(row, nowMin));
    viewportRef.current?.scrollTo({ top: Math.max(0, i * rowH - rowH), behavior: 'smooth' });
    say(`Channel: ${row.parsed.clean}`);
  };
  const expand = () => { setReturnToGuide(true); onNavigate('player'); };
  const togglePlay = () => {
    const el = document.querySelector<HTMLMediaElement>('#persistent-player video, #persistent-player audio');
    if (!el) { say('Nothing is playing'); return; }
    if (el.paused) el.play().catch(() => say('The browser blocked playback. Press Play again.')); else el.pause();
  };
  const toggleMute = () => {
    const el = document.querySelector<HTMLMediaElement>('#persistent-player video, #persistent-player audio');
    if (!el) { say('Nothing is playing'); return; }
    el.muted = !el.muted;
    setMuted(el.muted);
  };

  const jumpTo = (row: GuideRowModel) => {
    setJumpOpen(false);
    const i = rows.findIndex((r) => r.key === row.key);
    if (i >= 0 && viewportRef.current) viewportRef.current.scrollTo({ top: i * rowH, behavior: 'smooth' });
    else if (i < 0) { setGroup('All'); say('Cleared the group filter to show that channel'); }
  };

  // ---- Now / Next on the playing channel ----------------------------------------------------------------
  // Read from the loaded schedule of the channel that is playing; absent when that guide is not loaded (never invented).
  const nextUp = useMemo(() => {
    if (!nowPlaying?.channelId) return null;
    for (const t of GUIDE_TAB_IDS as readonly PlainTab[]) {
      const ld = loads[t];
      if (ld?.status !== 'ready') continue;
      const row = buildRows(t, ld.channels, nowMs).find((r) => r.channel.id === nowPlaying.channelId);
      if (!row || row.kind === 'LIVE') continue;
      const cur = row.cells.find((c) => c.slots.some((p) => p.id === nowPlaying.programId)) ?? cellAt(row, nowMin);
      const after = row.cells.filter((c) => (cur ? c.startMin >= cur.endMin : c.startMin > nowMin)).sort((a, b) => a.startMin - b.startMin)[0];
      if (after) return { row, cell: after };
    }
    return null;
  }, [nowPlaying?.channelId, nowPlaying?.programId, loads, nowMs, nowMin]);
  const playNext = () => { if (nextUp) tune(nextUp.row, nextUp.cell, true); else say('No later program is scheduled on this channel'); };
  const [prog, setProg] = useState<{ t: number; d: number } | null>(null);
  useEffect(() => {
    if (!active || pip !== 'open') { setProg(null); return; }
    const id = window.setInterval(() => {
      const el = document.querySelector<HTMLMediaElement>('#persistent-player video, #persistent-player audio');
      setProg(el && Number.isFinite(el.duration) && el.duration > 0 ? { t: el.currentTime, d: el.duration } : null);
    }, 750);
    return () => window.clearInterval(id);
  }, [active, pip, nowPlaying?.src]);
  const seekTo = (e: React.MouseEvent<HTMLElement>) => {
    const el = document.querySelector<HTMLMediaElement>('#persistent-player video, #persistent-player audio');
    if (!el || !Number.isFinite(el.duration)) return;
    const r = e.currentTarget.getBoundingClientRect();
    el.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * el.duration;
  };

  // ---- Movable miniplayer -------------------------------------------------------------------------------
  const bucket = phone ? 'phone' : 'desktop';
  const sheet = phone && pip === 'open'; // on a phone the open box is a full-width bottom sheet, so it is not draggable
  const view = () => ({ w: window.innerWidth, h: window.innerHeight });
  const placePip = (next: Pos) => {
    const r = pipRef.current?.getBoundingClientRect(); if (!r) return;
    const c = clampPipPos(next, { w: r.width, h: r.height }, view());
    lastPos.current = c; setPipPos(c);
  };
  const onGripDown = (e: React.PointerEvent<HTMLElement>) => {
    if (sheet || (e.target as HTMLElement).closest('button')) return;
    const r = pipRef.current?.getBoundingClientRect(); if (!r) return;
    dragRef.current = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onGripMove = (e: React.PointerEvent<HTMLElement>) => { const d = dragRef.current; if (d) placePip({ x: e.clientX - d.dx, y: e.clientY - d.dy }); };
  const onGripUp = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    if (lastPos.current) writePipPos(bucket, lastPos.current);
  };
  const onGripKey = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (sheet) return;
    const step = e.shiftKey ? 48 : 16; const r = pipRef.current?.getBoundingClientRect(); if (!r) return;
    const mv: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const m = mv[e.key]; if (!m) return;
    e.preventDefault(); e.stopPropagation(); placePip({ x: r.left + m[0], y: r.top + m[1] });
    if (lastPos.current) writePipPos(bucket, lastPos.current);
  };
  // one-press alternative to dragging: hop to the next screen corner
  const nextCorner = () => {
    const r = pipRef.current?.getBoundingClientRect(); if (!r) return;
    const v = view(), m = 18;
    const corners: Pos[] = [{ x: v.w - r.width - m, y: v.h - r.height - m }, { x: m, y: v.h - r.height - m }, { x: m, y: m + 56 }, { x: v.w - r.width - m, y: m + 56 }];
    let near = 0, best = Infinity;
    corners.forEach((c, i) => { const d = Math.hypot(c.x - r.left, c.y - r.top); if (d < best) { best = d; near = i; } });
    placePip(corners[(near + 1) % corners.length]);
    if (lastPos.current) writePipPos(bucket, lastPos.current);
  };
  useEffect(() => { setPipPos(readPipPos(bucket)); }, [bucket]);
  useEffect(() => {
    const on = () => setResizeTick((n) => n + 1);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  useEffect(() => { // keep a saved spot on screen after the window shrinks
    if (!pipPos || sheet) return;
    const r = pipRef.current?.getBoundingClientRect(); if (!r) return;
    const c = clampPipPos(pipPos, { w: r.width, h: r.height }, view());
    if (c.x !== pipPos.x || c.y !== pipPos.y) setPipPos(c);
  }, [resizeTick, pipPos, pip, sheet]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Inline video ---------------------------------------------------------------------------------------
  // There is exactly one player: App.tsx's #persistent-player. While this page is open and the box is open, CSS
  // (mainGuide.css) lays that same element over the box's frame using the rectangle measured here. Nothing is
  // remounted and no second <video> is created. Audio shows only its title in the box.
  const showVideo = Boolean(active && pip === 'open' && nowPlaying && nowPlaying.mediaType !== 'audio');
  useLayoutEffect(() => {
    const root = document.documentElement;
    const f = frameRef.current;
    if (!showVideo || !f) { root.removeAttribute('data-mg-pip'); return; }
    const r = f.getBoundingClientRect();
    root.style.setProperty('--mg-vx', `${Math.round(r.left)}px`);
    root.style.setProperty('--mg-vy', `${Math.round(r.top)}px`);
    root.style.setProperty('--mg-vw', `${Math.round(r.width)}px`);
    root.style.setProperty('--mg-vh', `${Math.round(r.height)}px`);
    root.setAttribute('data-mg-pip', 'open');
  });
  useEffect(() => () => {
    const root = document.documentElement;
    root.removeAttribute('data-mg-pip');
    ['--mg-vx', '--mg-vy', '--mg-vw', '--mg-vh'].forEach((k) => root.style.removeProperty(k));
  }, []);

  const focusCell = (r: number, c: number): boolean => {
    const el = viewportRef.current?.querySelector<HTMLElement>(`[data-mg-r="${r}"][data-mg-c="${c}"]`);
    if (el) { el.focus(); return true; }
    return false;
  };
  const onCellKey = (e: ReactKeyboardEvent<HTMLElement>, r: number, c: number, row: GuideRowModel, cell: Cell | null) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); focusCell(r, c + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); focusCell(r, c - 1); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); if (!focusCell(r + 1, c)) focusCell(r + 1, 0); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (!focusCell(r - 1, c)) focusCell(r - 1, 0); }
    else if (e.key === 'Enter') { e.preventDefault(); tune(row, cell); }
    else if (e.key === 'i' || e.key === 'I') { e.preventDefault(); e.stopPropagation(); openDetails(row, cell, e.currentTarget); }
  };

  // Keys only act while focus is inside this page's root. "/", Ctrl/Cmd+K, R, Backspace and Alt+arrows are left to the app.
  const onRootKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') { if (e.key === 'Escape') setJumpOpen(false); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key) {
      case 'Escape': if (help) setHelp(false); else if (drawer) closeDetails(); else if (jumpOpen) setJumpOpen(false); break;
      case '?': e.preventDefault(); setHelp((v) => !v); break;
      case ',': e.preventDefault(); scrub(-STEP_MIN); break;
      case '.': e.preventDefault(); scrub(STEP_MIN); break;
      case 'n': case 'N': e.preventDefault(); goNow(); break;
      case 'j': case 'J': e.preventDefault(); setJumpOpen((v) => !v); break;
      case 'm': case 'M': e.preventDefault(); toggleMute(); break;
      case '[': e.preventDefault(); stepChannel(-1); break;
      case ']': e.preventDefault(); stepChannel(1); break;
      case 'f': case 'F': e.preventDefault(); expand(); break;
      default: break;
    }
  };

  const cellStyle = (c: Cell) => {
    const s = Math.max(c.startMin, start), e = Math.min(c.endMin, start + WINDOW_MIN);
    return { left: (s - start) * ppm + 2, width: Math.max(40, (e - s) * ppm - 4) };
  };

  const renderCell = (row: GuideRowModel, c: Cell, r: number, idx: number, absolute: boolean): ReactNode => {
    const isNow = c.startMin <= nowMin && c.endMin > nowMin;
    const label = cellLabel(c);
    return (
      <div key={`${c.program.id}-${idx}`} role="gridcell" tabIndex={0} data-mg-r={r} data-mg-c={idx} className={`mg-cell${isNow ? ' is-now' : ''}`}
        style={absolute ? cellStyle(c) : { height: 80 }} onClick={() => tune(row, c)} onKeyDown={(e) => onCellKey(e, r, idx, row, c)}>
        <div className="mg-cell-head">
          <div>
            <div className="mg-ctitle">{label}</div>
            <div className="mg-cmeta"><span>{formatRange(c.startMin, c.endMin)}</span>{isNow && <span className="left">{formatRemaining(c.endMin, nowMin)}</span>}</div>
          </div>
          <button type="button" className="mg-info" aria-label={`Details for ${c.title}`} onClick={(e) => { e.stopPropagation(); openDetails(row, c, e.currentTarget); }}>i</button>
        </div>
        {isNow && <div className="mg-prog" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progressPct(c, nowMin))} aria-label={formatRemaining(c.endMin, nowMin)}><i style={{ width: `${progressPct(c, nowMin)}%` }} /></div>}
      </div>
    );
  };

  const renderRow = (row: GuideRowModel, r: number): ReactNode => {
    let body: ReactNode;
    if (row.kind === 'LIVE') {
      body = (
        <div role="gridcell" tabIndex={0} data-mg-r={r} data-mg-c={0} className="mg-cell mg-banner" style={phone ? { height: 80 } : undefined}
          onClick={() => tune(row, null)} onKeyDown={(e) => onCellKey(e, r, 0, row, null)}>
          <div className="mg-cell-head">
            <div><div className="mg-ctitle">{row.parsed.clean}</div><div className="mg-cmeta">Live stream. No fixed program schedule.</div></div>
            <button type="button" className="mg-info" aria-label={`Details for ${row.parsed.clean}`} onClick={(e) => { e.stopPropagation(); openDetails(row, null, e.currentTarget); }}>i</button>
          </div>
        </div>
      );
    } else if (row.cells.length === 0) {
      body = <div role="gridcell" className="mg-cell mg-gap mg-banner" style={phone ? { height: 80 } : undefined}><div className="mg-ctitle">No schedule for this channel</div></div>;
    } else if (phone) {
      const now = cellAt(row, nowMin);
      const upcoming = visibleCells(row, start).filter((c) => c !== now && c.endMin > nowMin);
      body = (
        <>
          {now ? renderCell(row, now, r, 0, false) : <div role="gridcell" className="mg-cell mg-gap" style={{ height: 80 }}><div className="mg-ctitle">No schedule right now</div></div>}
          <div className="mg-strip-up">
            {upcoming.map((c, i) => renderCell(row, c, r, i + 1, false))}
            {showsEndCap(row, start) && <div className="mg-endcap" role="gridcell" style={{ height: 80 }}>Schedule ends {formatClock(row.endMin ?? 0)}</div>}
          </div>
        </>
      );
    } else {
      const vis = visibleCells(row, start);
      const nodes: ReactNode[] = [];
      let cursor = start;
      vis.forEach((c, i) => {
        if (c.startMin - cursor >= 30 && cursor >= (row.cells[0]?.startMin ?? 0) - 1) {
          nodes.push(<div key={`gap-${i}`} role="gridcell" className="mg-cell mg-gap" style={{ left: (cursor - start) * ppm + 2, width: (c.startMin - cursor) * ppm - 4 }}><div className="mg-ctitle">No schedule</div></div>);
        }
        nodes.push(renderCell(row, c, r, i, true));
        cursor = Math.max(cursor, c.endMin);
      });
      if (showsEndCap(row, start)) nodes.push(<div key="endcap" className="mg-endcap" role="gridcell" style={{ left: ((row.endMin ?? 0) - start) * ppm + 4, width: 200 }}>Schedule ends {formatClock(row.endMin ?? 0)}</div>);
      body = nodes;
    }
    return (
      <div key={row.key} className="mg-row" role="row" id={`mg-${row.key}`} style={{ height: rowH }}>
        <ChannelCell row={row} fav={favs.includes(favId(tab, row.channel.id))} onFav={() => flipFav(row)} />
        <div className="mg-track" style={phone ? undefined : { width: WINDOW_MIN * ppm }}>{body}</div>
      </div>
    );
  };

  const ticks = Array.from({ length: WINDOW_MIN / 30 }, (_, i) => start + i * 30);
  const nowOffset = (nowMin - start) * ppm;
  const maxLabel = maxEnd !== null ? formatClock(maxEnd) : '';
  const results = useMemo(() => searchRows(allRows, jumpQuery).slice(0, 60), [allRows, jumpQuery]);

  const shortcuts: [string, string][] = [
    ['Arrow keys', 'Move between cells'], ['Enter', 'Tune the focused program'], ['I', 'Open the details drawer'], ['Esc', 'Close the drawer or this list'],
    [', and .', 'Scrub the timeline 1 hour back or forward'], ['N', 'Jump the timeline to now'], ['J', 'Open Jump to channel'], ['M', 'Mute or unmute the app player'],
    ['[ and ]', 'Previous or next channel in the list'], ['F', 'Expand the player to full size'], ['?', 'Show this list'],
  ];

  return (
    <div className={`mg-root${phone ? ' mg-phone' : ''}`} data-testid="main-guide" onKeyDown={onRootKey}>
      {toast && <div className="mg-toast" role="status">{toast}</div>}
      <header className="mg-head">
        <h1 className="mg-title">Main Guide View</h1>
        <span className="mg-tz" title="Your local time zone">{tzLabel()}</span>
        {tab !== 'pages' && <>
          <button type="button" className="mg-btn is-on" onClick={goNow} title="Jump timeline to now (N)">{phone ? 'Now' : `Now · ${formatClock(nowMin)}`}</button>
          <button type="button" className="mg-btn" aria-label="Scrub timeline earlier" title="Earlier 1h (Shift: 3h) [,]" disabled={start <= 0} onClick={(e) => scrub(e.shiftKey ? -3 * STEP_MIN : -STEP_MIN)}>&lt;</button>
          <button type="button" className="mg-btn" aria-label="Scrub timeline later" disabled={!canScrubLater(start, maxEnd)}
            title={!canScrubLater(start, maxEnd) && maxEnd !== null ? `No schedule beyond ${maxLabel}` : 'Later 1h (Shift: 3h) [.]'} onClick={(e) => scrub(e.shiftKey ? 3 * STEP_MIN : STEP_MIN)}>&gt;</button>
        </>}
        <button type="button" className="mg-btn" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" onClick={() => setHelp(true)}>?</button>
      </header>
      <div className="mg-bar" style={{ position: 'relative' }}>
        <div className="mg-pills" role="tablist" aria-label="Guides">
          {TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`mg-pill${tab === t.id ? ' is-on' : ''}`} onClick={() => switchTab(t.id)}>{t.label}</button>)}
        </div>
        {tab !== 'pages' && <button type="button" className="mg-btn is-on" aria-expanded={jumpOpen} onClick={() => setJumpOpen((v) => !v)}>Jump to channel</button>}
        {jumpOpen && tab !== 'pages' && (
          <div className="mg-pop" role="dialog" aria-label="Jump to channel">
            <input className="mg-input" autoFocus placeholder="Search channel or group…" value={jumpQuery} onChange={(e) => setJumpQuery(e.target.value)} />
            <div className="mg-results">
              {results.length === 0 && <div className="mg-note">No channel matches.</div>}
              {results.map((r) => {
                const pinned = startPin?.channelId === r.channel.id && startPin.tab === tab;
                return (
                  <div key={r.key} className="mg-resrow">
                    <button type="button" className="mg-res" onClick={() => jumpTo(r)}><span>{r.parsed.clean}</span><span className="mg-cmeta">{r.channel.group ?? ''}</span></button>
                    <button type="button" className={`mg-btn mg-pin${pinned ? ' is-on' : ''}`} aria-pressed={pinned} aria-label={pinned ? `Stop starting on ${r.parsed.clean}` : `Start the guide on ${r.parsed.clean}`} title={pinned ? 'Starting here. Click to clear' : 'Start the guide here'} onClick={() => pinStart(r)}>{pinned ? '★' : '☆'}</button>
                  </div>
                );
              })}
            </div>
            <div className="mg-startrow">
              {startPin
                ? (<><span className="mg-cmeta">Starts on: <strong>{startPin.name}</strong> ({TABS.find((t) => t.id === startPin.tab)?.label})</span><span style={{ display: 'flex', gap: 4 }}><button type="button" className="mg-btn" onClick={goStart}>Go there</button><button type="button" className="mg-btn" onClick={clearStart}>Clear</button></span></>)
                : <span className="mg-cmeta">Tap ☆ on a channel to make the guide start there.</span>}
            </div>
          </div>
        )}
      </div>
      {tab !== 'pages' && groups.length > 0 && (
        <div className="mg-bar" style={{ paddingTop: 0, borderTop: 0 }}>
          <div className="mg-pills" role="tablist" aria-label="Groups">
            {['All', ...(favCount > 0 ? [FAV_GROUP] : []), ...groups.map((g) => g.group)].map((g) => <button key={g} type="button" role="tab" aria-selected={group === g} className={`mg-pill${group === g ? ' is-on' : ''}`} onClick={() => { setGroup(g); setScrollTop(0); if (viewportRef.current) viewportRef.current.scrollTop = 0; }}>{g}</button>)}
          </div>
        </div>
      )}
      {state?.status === 'loading' && <div className="mg-strip" role="progressbar" aria-label="Loading schedule" />}
      <div className="mg-note">
        {tab === 'pages' ? 'These open their own AJN pages.' : state?.status === 'ready' ? `${rows.length} of ${allRows.length} channels` : ''}
        {stale && cacheEntry && <span className="mg-stale">Schedule may be out of date (updated {formatClock(nowMinutes(cacheEntry.fetchedAt))})</span>}
      </div>

      {tab === 'pages' && (
        <div className="mg-card">
          <h2>AJN Pages</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {PAGE_LINKS.map((p) => (
              <button key={p.dest} type="button" className="mg-res" onClick={() => onNavigate(p.dest)}>
                <span><strong>{p.label}</strong><br /><span className="mg-cmeta">{p.text}</span></span><span className="mg-badge amber">Opens page</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {tab !== 'pages' && state?.status === 'loading' && <div>{[1, 2, 3, 4].map((i) => <div key={i} className="mg-skel" />)}</div>}
      {tab !== 'pages' && state?.status === 'error' && (
        <div className="mg-card"><span className="mg-badge rose">Schedule unavailable</span><h2 style={{ marginTop: 10 }}>The {TABS.find((t) => t.id === tab)?.label} schedule did not load</h2>
          <p className="mg-cmeta">{state.message}</p><button type="button" className="mg-btn is-on" onClick={() => load(tab)}>Retry</button></div>
      )}
      {tab !== 'pages' && state?.status === 'ready' && rows.length === 0 && <div className="mg-card"><h2>No channels to show</h2><p className="mg-cmeta">{group === 'All' ? 'This guide returned no channels.' : 'No channels in this group.'}</p></div>}
      {tab !== 'pages' && state?.status === 'ready' && rows.length > 0 && (
        <div className="mg-viewport" ref={viewportRef} onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}>
          <div className="mg-grid" role="grid" aria-label="Main Guide schedule" style={phone ? undefined : { width: colW + WINDOW_MIN * ppm }}>
            <div className="mg-ruler" role="row">
              <div className="mg-corner" role="columnheader">Channel</div>
              {!phone && (
                <div className="mg-ticks" style={{ width: WINDOW_MIN * ppm }}>
                  {ticks.map((t) => <div key={t} className="mg-tick" role="columnheader" style={{ width: 30 * ppm }}>{formatClock(t)}</div>)}
                  {nowOffset >= 0 && nowOffset <= WINDOW_MIN * ppm && <div className="mg-nowline" style={{ left: nowOffset }}><span className="mg-nowpill">{formatClock(nowMin)}</span></div>}
                </div>
              )}
            </div>
            <div style={{ height: win.topSpacer }} />
            {rows.slice(win.start, win.end).map((row, i) => renderRow(row, win.start + i))}
            <div style={{ height: win.bottomSpacer }} />
          </div>
        </div>
      )}

      <WallsStrip onNavigate={onNavigate} className="mt-3" />

      {drawer && (
        <div className="mg-backdrop" role="dialog" aria-modal="true" aria-label="Program details" onClick={closeDetails}>
          <aside className="mg-drawer" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}><Badges row={drawer.row} /><button type="button" className="mg-btn" autoFocus aria-label="Close details" onClick={closeDetails}>Close</button></div>
            <h2 style={{ fontFamily: 'Newsreader,Georgia,serif', fontSize: 22, margin: 0 }}>{drawer.cell?.title ?? drawer.row.parsed.clean}</h2>
            <div className="mg-cmeta">{drawer.row.parsed.clean}{drawer.cell ? ` · ${formatRange(drawer.cell.startMin, drawer.cell.endMin)}` : ''}</div>
            <button type="button" className={`mg-btn${isFav(drawer.row) ? ' is-on' : ''}`} aria-pressed={isFav(drawer.row)} onClick={() => flipFav(drawer.row)}>{isFav(drawer.row) ? '★ Favorite channel' : '☆ Add channel to favorites'}</button>
            {(drawer.cell?.program.description || drawer.row.channel.programs[0]?.description) && <p style={{ margin: 0 }}>{drawer.cell?.program.description ?? drawer.row.channel.programs[0]?.description}</p>}
            {(() => { const w = wallForChannel(drawer.row.channel.guideId ?? tab, drawer.row.parsed.clean); return w ? <button type="button" className="mg-btn" onClick={() => openWall(w, onNavigate)}>Watch on wall</button> : null; })()}
            {drawer.row.kind === 'AJN LOOP' && <div className="mg-note-box">AJN replay schedule, not the original air time.</div>}
            {drawer.row.kind === 'LIVE' && <div className="mg-note-box">Live stream with no fixed program schedule.</div>}
            {drawer.cell && drawer.cell.slots.length > 1 && (
              <div><strong style={{ fontSize: 13 }}>Merged broadcast slots</strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }} className="mg-cmeta">{drawer.cell.slots.map((s, i) => <li key={`${s.id}-${i}`}>{formatClock(localHours(s, nowMs).sHour * 60)} – {formatClock(localHours(s, nowMs).eHour * 60)} · {s.title}</li>)}</ul>
              </div>
            )}
            <div style={{ display: 'flex', gap: 10, marginTop: 'auto', paddingTop: 12 }}>
              {(() => {
                const onAir = drawer.row.kind === 'LIVE' || (drawer.cell !== null && drawer.cell.startMin <= nowMin && drawer.cell.endMin > nowMin);
                return (<>
                  <button type="button" className="mg-btn is-on" style={{ flex: 1 }} onClick={() => { tune(drawer.row, drawer.cell); setDrawer(null); }}>{onAir ? 'Tune live' : 'Play from start'}</button>
                  {drawer.row.kind === 'AJN LOOP' && onAir && <button type="button" className="mg-btn" style={{ flex: 1 }} onClick={() => { tune(drawer.row, drawer.cell, true); setDrawer(null); }}>From start</button>}
                </>);
              })()}
            </div>
          </aside>
        </div>
      )}

      {help && (
        <div className="mg-backdrop center" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onClick={() => setHelp(false)}>
          <div className="mg-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h2 style={{ fontFamily: 'Newsreader,Georgia,serif', margin: 0, fontSize: 22 }}>Keyboard shortcuts</h2><button type="button" className="mg-btn" autoFocus onClick={() => setHelp(false)}>Close (Esc)</button></div>
            <table className="mg-table"><thead><tr><th>Key</th><th>Action</th></tr></thead><tbody>{shortcuts.map(([k, a]) => <tr key={k}><td><span className="mg-kbd">{k}</span></td><td>{a}</td></tr>)}</tbody></table>
          </div>
        </div>
      )}

      {pip === 'min' && (
        <div ref={pipRef} className="mg-pip is-min" role="region" aria-label="App player minimized" style={pipPos ? { left: pipPos.x, top: pipPos.y, right: 'auto', bottom: 'auto' } : undefined}>
          <span className="mg-pip-title" tabIndex={0} role="group" aria-label="Move player box: drag, or use the arrow keys" title="Drag to move" onPointerDown={onGripDown} onPointerMove={onGripMove} onPointerUp={onGripUp} onPointerCancel={onGripUp} onKeyDown={onGripKey}>{nowPlaying?.title ?? 'App player'}</span>
          <span style={{ display: 'flex', gap: 4 }}>
            <button type="button" className="mg-btn" aria-label="Restore player box" onClick={() => setPip('open')}>↗</button>
            <button type="button" className="mg-btn" aria-label="Close player box" onClick={() => setPip('closed')}>✕</button>
          </span>
        </div>
      )}
      {pip === 'open' && (
        <div ref={pipRef} className="mg-pip" role="region" aria-label="App player" style={pipPos && !sheet ? { left: pipPos.x, top: pipPos.y, right: 'auto', bottom: 'auto' } : undefined}>
          <div className="mg-pip-grip" tabIndex={sheet ? -1 : 0} role="group" aria-label="App player. Drag this bar to move the box, or use the arrow keys" title={sheet ? undefined : 'Drag to move'} onPointerDown={onGripDown} onPointerMove={onGripMove} onPointerUp={onGripUp} onPointerCancel={onGripUp} onKeyDown={onGripKey}>
            <span className="mg-pip-title">{nowPlaying ? nowPlaying.title : 'App player'}</span>
            {!sheet && <button type="button" className="mg-btn" aria-label="Move player box to the next corner" title="Next corner" onClick={nextCorner}>⤢</button>}
          </div>
          <div ref={frameRef} className={`mg-pip-frame${showVideo ? ' is-video' : ''}`}>
            {!showVideo && (
              <div className="mg-pip-mid">
                {nowPlaying ? (<><strong style={{ fontFamily: 'Newsreader,Georgia,serif' }}>{nowPlaying.title}</strong><span className="mg-cmeta">{nowPlaying.channelName ?? nowPlaying.subtitle ?? ''}</span>{nowPlaying.mediaType === 'audio' && <span className="mg-badge amber">Audio playing</span>}</>)
                  : (<><strong>Nothing tuned</strong><span className="mg-cmeta">Select any playable channel to tune</span></>)}
              </div>
            )}
          </div>
          {prog && <div className="mg-pip-seek" role="slider" aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.round(prog.d)} aria-valuenow={Math.round(prog.t)} onClick={seekTo}><span style={{ width: `${Math.min(100, (prog.t / prog.d) * 100)}%` }} /></div>}
          <div className="mg-pip-next" aria-live="polite">
            {nowPlaying && <span className="mg-badge amber">Now playing</span>}
            <span className="mg-pip-chan"><button type="button" className="mg-btn" aria-label="Previous channel ([)" title="Previous channel ([)" onClick={() => stepChannel(-1)}>‹ Ch</button><button type="button" className="mg-btn" aria-label="Next channel (])" title="Next channel (])" onClick={() => stepChannel(1)}>Ch ›</button></span>
            {nextUp ? <span className="mg-pip-nexttext"><strong>Next</strong> {formatClock(nextUp.cell.startMin)} · {nextUp.cell.title}</span> : nowPlaying ? <span className="mg-cmeta">No later program listed</span> : null}
          </div>
          <div className="mg-pip-ctl">
            <button type="button" className="mg-btn" aria-label="Play or pause" title="Play or pause" onClick={togglePlay}>⏯</button>
            <button type="button" className="mg-btn" aria-label={muted ? 'Unmute (M)' : 'Mute (M)'} title="Mute / Unmute (M)" onClick={toggleMute}>{muted ? 'Unmute' : 'Mute'}</button>
            <button type="button" className="mg-btn" aria-label="Play next program" title={nextUp ? `Play next: ${nextUp.cell.title}` : 'No later program listed'} disabled={!nextUp} onClick={playNext}>Next ⏭</button>
            <button type="button" className="mg-btn" title="Expand to the full player (F)" onClick={expand}>Expand</button>
            <button type="button" className="mg-btn" aria-label="Minimize player box" onClick={() => setPip('min')}>—</button>
            <button type="button" className="mg-btn" aria-label="Close player box" onClick={() => setPip('closed')}>✕</button>
          </div>
        </div>
      )}
      {pip === 'closed' && <button type="button" className="mg-btn" style={{ position: 'fixed', right: 18, bottom: 18, zIndex: 50 }} onClick={() => setPip('open')}>Show player box</button>}
    </div>
  );
}
