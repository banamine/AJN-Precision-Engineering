/* AJN On Air: the daily run of show (podcast, then live radio, then podcast) as a 16:9 broadcast frame.
 * Audio first. One foreground audio source at a time; the engine (engine.js) decides, this page shows and does what it says.
 * &debug=1 shows the engine state and log. (Clean view and the camera-corner reservation were removed 2026-11-23: a camera is laid over the page instead.)
 * Everything on screen is real data or an explicit "unavailable" note; nothing is invented. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMarquee } from '../hooks/useMarquee';
import { useToast } from '../components/toast/ToastProvider';
import { AJN_PLAYOUT as E } from './engine.js';
import { DEFAULT_PARAMS, LIVE_STATIONS, STATION_LOGO, buildRunOfShowFromEdition, segmentIndexAt, type Segment } from './runOfShow';
import { useOnAirPlayout } from './useOnAirPlayout';
import OnAirSpectrum from './OnAirSpectrum';
import OnAirControls from './OnAirControls';
import ArchiveOnThisDay from './ArchiveOnThisDay';
import { useDeskStories } from './useDeskStories';
import { rankForToday } from '../desk/onThisDay';
import { StoryWindow } from '../desk/StoryWindow';
import { isSaved, loadSaved, saveSaved, toggleSaved } from '../desk/savedStories';
import type { DeskItem } from '../desk/useDesk';
import PanelCarousel from './PanelCarousel';
import DeckPicture from './DeckPicture';
import { loadLibraryAlbums, type LibAlbum } from './libraryTracks';
import { useOnAirData, WEATHER_CITIES } from './useOnAirData';
import { useAjnFeeds } from '../hooks/useAjnFeeds';
import { bigPanelAt } from './bigPanelPlan';
import { areaPanel, availableAreas, isAreaType, type AreaInputs } from './aroundTheApp';
import AroundTheApp from './AroundTheApp';
import { useTickerSpeed } from './useTickerSpeed';
import { useOnAirFiller, poolSize } from './useOnAirFiller';
import { DEFAULT_BACKFILL } from './backfill';
import { stageVirtualSize, isPortraitSize, type StageSize } from './stageSize';
import { comingUp, cycleStart, daypartRest, hmLabel, remainingLabel, stillToComeToday } from './scheduleView';
import { nextAirings } from './nextAirings';
import { denverDateKey, denverMidnight } from '../utils/dailyEdition';
import { useDailyEdition } from '../hooks/useDailyEdition';
import { useLiveRadioNowPlaying } from '../hooks/useLiveRadioNowPlaying';
import { ShowArt } from '../components/ShowArt';
import { isReadableTitle } from './storyReadable';
import OnAirCaptions, { archivePathOf } from './OnAirCaptions';
import { useOtrEpisodeInfo, airedLabel } from './otrEpisodeInfo';
import { useCaptionTrack } from '../news/captions/useCaptionTrack';
import { buildPlannerDay, dayKeyAt, mergeNewPlan, rolloverAction, sameSchedule, segmentsAfter, segmentsFrom, type PlannerBuild } from './plannerAdapter';
import TodaysLineup from './TodaysLineup';
import { buildLineup, rowsOfDay } from './lineupView';
import songsData from '../data/onAirSongs.json';
import stationIdsData from '../data/stationIds.json';
import type { MusicTrack } from './musicLibrary';
import './onair.css';
import './gapGuard.css';

// One ticker only: the headlines run along the bottom, so there is no Headlines panel. "Still to come" replaces the old Missed shows and Around the clock panels.
/** How long the large right-hand panel holds each of its contents before it crossfades to the next. */
const BIG_PANEL_DWELL_MS = 45_000;
/** The whole-day TV guide; it holds the big panel for three 15-second pages. */
const LINEUP_TYPE = "Today's lineup";
/* Board merge (2026-11-25): Last songs and Live now are inside the Now card and the music stage; Still to come duplicated Coming up; Homepage reel was never available. */
const PANEL_CATALOG = ['Digest', 'Weather', 'On this day', 'Station ID card', 'Clock card', 'Show card'];
const classicParams = DEFAULT_PARAMS;
/** Day-planner mode: the planner chooses the songs, so the music source is the Library (backup stretches say Live 109 on their own segments). */
const plannerParams = { ...DEFAULT_PARAMS, musicSource: 'Library' as const };
const PLANNER_KEY = 'ajn.onAirPlanner.v1';
const SONGS = songsData as unknown as MusicTrack[];
const SONG_GENRES: ReadonlySet<string> = new Set(SONGS.map((t) => t.genre));
const BACKUP_STATIONS = Object.keys(LIVE_STATIONS);
/** Default ON. Turn off with ?planner=0 (or the chip in the header); the choice is remembered on this device. */
function plannerWanted(): boolean {
  try {
    const q = new URLSearchParams((window.location.search || '') + '&' + (window.location.hash.split('?')[1] ?? '')).get('planner');
    if (q === '0' || q === '1') { localStorage.setItem(PLANNER_KEY, q); return q === '1'; }
    return localStorage.getItem(PLANNER_KEY) !== '0';
  } catch { return true; }
}
type Rect = { x: number; y: number; w: number; h: number };
const boxStyleIn = (r: Rect, vw: number, vh: number): React.CSSProperties => ({ left: `${(r.x / vw) * 100}%`, top: `${(r.y / vh) * 100}%`, width: `${(r.w / vw) * 100}%`, height: `${(r.h / vh) * 100}%` });
const fitClass = (t: string): string => (t.length <= 22 ? 'fit-1' : t.length <= 38 ? 'fit-2' : 'fit-3');
const hms = (ms: number): string => E.formatDenverHMS(ms) as string;
const mmss = (s: number): string => E.formatMMSS(s) as string;
const kindForPanel = (type: string): string => {
  if (type === 'Show card' || type === 'Last songs') return 'show';
  if (type === 'Clock card' || type === 'Live now') return 'now';
  if (type === 'Station ID card' || type === 'Still to come') return 'when';
  if (type === 'Digest') return 'digest';
  if (type === 'Weather') return 'weather';
  if (type === LINEUP_TYPE) return 'lineup';
  if (isAreaType(type)) return 'area';
  return 'story';
};

function readQuery(): { debug: boolean } {
  const search = typeof window === 'undefined' ? '' : window.location.search;
  const hashQ = typeof window === 'undefined' ? '' : (window.location.hash.split('?')[1] ?? '');
  const dbg = new URLSearchParams(search || `?${hashQ}`).get('debug') === '1' || new URLSearchParams(hashQ).get('debug') === '1';
  return { debug: dbg };
}

export default function OnAirPage({ stopExistingPlayback, active = true }: { stopExistingPlayback?: () => void; active?: boolean }) {
  const initial = useMemo(readQuery, []);
  const [albums, setAlbums] = useState<LibAlbum[] | null>(null);
  const [albumsFailed, setAlbumsFailed] = useState(false);
  const lastPanels = useRef<Array<string | null>>([null, null, null, null]);

  const edition = useDailyEdition(true);
  const ed = edition.edition;
  const filler = useOnAirFiller(true);
  const rosKey = `${ed?.editionId ?? 'none'}|${filler.pool?.builtAt ?? 'none'}`;
  // The day is planned from today's fresh podcasts (if any) plus real backfill clips. Without the pool: the old edition-only list.
  const wantPlanner = useMemo(plannerWanted, []);
  // The day to plan is the broadcast day (05:00 to 05:00 Denver) that now is in, not the edition's calendar date: between midnight and 05:00 the edition is already tomorrow's.
  const [dayNow, setDayNow] = useState(() => dayKeyAt(Date.now()));
  useEffect(() => { const id = window.setInterval(() => { if (!startedRef.current) setDayNow(dayKeyAt(Date.now())); }, 30_000); return () => window.clearInterval(id); }, []);
  const plannerBuild = useMemo<PlannerBuild | null>(() => {
    if (!wantPlanner) return null;
    try { return buildPlannerDay({ edition: ed, pool: filler.pool, songs: SONGS, genres: SONG_GENRES, stationIds: stationIdsData as never, backupStations: BACKUP_STATIONS, dateKey: dayNow }); }
    catch (e) { return { ok: false, reason: `the day planner failed: ${e instanceof Error ? e.message : String(e)}`, plan: null, segments: [], summary: null, notes: [] }; }
  }, [rosKey, wantPlanner, dayNow]); // eslint-disable-line react-hooks/exhaustive-deps
  // Once the player has started, the mode never flips under it.
  const startedRef = useRef(false);
  const modeRef = useRef(false);
  if (!startedRef.current) modeRef.current = !!plannerBuild?.ok;
  const plannerActive = modeRef.current;
  const params = plannerActive ? plannerParams : classicParams;
  const built = useMemo<{ ros: Segment[]; edId: string | null }>(() => {
    const H = 48 * 3600 * 1000;
    if (plannerBuild?.ok && ed) return { ros: plannerBuild.segments, edId: ed.editionId };
    if (ed) return { ros: buildRunOfShowFromEdition(ed, params, ed.startMs, ed.startMs + H, 1, filler.pool), edId: ed.editionId };
    if (poolSize(filler.pool) > 0) { const t = Date.now(); const start = denverMidnight(t, 0); return { ros: buildRunOfShowFromEdition(null, params, start, start + H, 1, filler.pool, DEFAULT_BACKFILL, denverDateKey(t)), edId: null }; }
    return { ros: [], edId: null };
  }, [rosKey, plannerBuild]); // eslint-disable-line react-hooks/exhaustive-deps
  const ros = built.ros;

  useEffect(() => {
    const ctl = new AbortController();
    loadLibraryAlbums(ctl.signal).then((a) => { setAlbums(a); setAlbumsFailed(a.length === 0); }).catch((e) => { if ((e as Error).name !== 'AbortError') setAlbumsFailed(true); });
    return () => ctl.abort();
  }, []);

  const playout = useOnAirPlayout({ ros, albums, albumsFailed, params, onStart: () => { startedRef.current = true; stopExistingPlayback?.(); } });
  const { machine, nowMs } = playout;
  // Weather: one city per appearance of the weather panel. The turn advances when the panel leaves the screen, so the next city is already loaded when it comes round.
  const [weatherTurn, setWeatherTurn] = useState(() => Math.floor(Math.random() * WEATHER_CITIES.length));
  const data = useOnAirData(ed, nowMs, params.headlineMaxAgeHours, weatherTurn);

  // A newer edition while on air: append it after the music block that is playing; the current episode always finishes untouched.
  const adopted = useRef<string | null>(null);
  const pendingEd = useRef<typeof ed>(null);
  const failedEd = useRef<string | null>(null);
  useEffect(() => {
    if (!ed) return;
    const base = adopted.current ?? built.edId;      // the edition the on-air list was built from (null when it started on backfill alone)
    if (base !== ed.editionId) pendingEd.current = ed;
  }, [ed, built.edId]);
  const lastRollCheck = useRef(0);
  useEffect(() => {
    const planFor = (e: NonNullable<typeof ed>, dateKey: string): PlannerBuild => buildPlannerDay({ edition: e, pool: filler.pool, songs: SONGS, genres: SONG_GENRES, stationIds: stationIdsData as never, backupStations: BACKUP_STATIONS, dateKey });
    const id = window.setInterval(() => {
      if (!playout.started) return;
      // 1. A newer edition for the broadcast day that is on air: replace only what is still to come, after the music block that is playing.
      const p = pendingEd.current;
      if (p && p.editionId !== failedEd.current) {
        const done = playout.replaceFromNextBlock((after) => {
          if (plannerActive) {
            const day = dayKeyAt(after);
            if (p.dateKey !== day) return [];   // another broadcast day's edition: the day roll-over below handles a later one, an older one is ignored
            const b = planFor(p, day);
            if (!b.ok) { failedEd.current = p.editionId; return []; }
            const cut = segmentsAfter(b, after);
            if (sameSchedule(cut, playout.ros.filter((x) => x.startMs >= after - 60_000))) { adopted.current = p.editionId; pendingEd.current = null; return []; } // nothing still to come changes
            // Audio that already played is never played again; a gap keeps the new plan on its Denver times (stand-in music).
            return mergeNewPlan(playout.ros.filter((x) => x.endMs <= after + 1000), cut, after, BACKUP_STATIONS[0] ?? 'Classic Rock 109');
          }
          // Classic mode: the same clock-anchored list the page started from, cut at `after`. Never a fresh loop from the first show (that replayed Red Eye).
          const H = 48 * 3600 * 1000;
          return segmentsFrom(buildRunOfShowFromEdition(p, params, p.startMs, p.startMs + H, 1, filler.pool), after);
        });
        if (done) { adopted.current = p.editionId; pendingEd.current = null; }
      }
      // 2. Day roll-over (planner mode): the list never runs out and wraps to an old day's first show. The next day's plan is added when its edition exists; a live-station stand-in covers a late edition.
      if (plannerActive && Date.now() - lastRollCheck.current >= 5000) {
        lastRollCheck.current = Date.now();
        const act = rolloverAction(playout.ros, Date.now(), ed, planFor, playout.machine?.segmentId ?? null, BACKUP_STATIONS[0] ?? 'Classic Rock 109');
        if (act.kind === 'next-day') { if (playout.extendRunOfShow(() => act.segments) && ed) { adopted.current = ed.editionId; if (pendingEd.current?.dateKey === act.dayKey) pendingEd.current = null; } }
        else if (act.kind === 'bridge') playout.extendRunOfShow((ros) => [...ros, act.segment]);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [playout, filler.pool, plannerActive, ed]); // eslint-disable-line react-hooks/exhaustive-deps

  // Active live station: its own song feed drives the "now playing" text and the music block's exit on a song change.
  const seg = machine?.activeSegment ?? null;
  const effSrc = (seg?.plannedSource) ?? (machine ? (machine.blockSourceOverride ?? machine.musicSource) : params.musicSource);
  const liveStationId = seg && seg.type === 'music' && effSrc === 'Live 109' ? (LIVE_STATIONS[seg.musicStation ?? '']?.id ?? null) : null;
  const np = useLiveRadioNowPlaying(liveStationId);
  const songKey = np.current ? `${np.current.artist}|${np.current.title}` : '';
  const prevSong = useRef('');
  useEffect(() => {
    if (!liveStationId) { prevSong.current = ''; return; }
    if (songKey && prevSong.current && songKey !== prevSong.current) playout.notifySongChange();
    if (songKey) prevSong.current = songKey;
  }, [songKey, liveStationId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (liveStationId && np.state === 'stale') playout.notifyFeedStale(); }, [np.state, liveStationId]); // eslint-disable-line react-hooks/exhaustive-deps


  const idx = ros.length ? (machine && machine.state !== 'IDLE' ? Math.max(0, playout.ros.findIndex((s) => s.id === machine.segmentId)) : segmentIndexAt(playout.ros, nowMs)) : -1;
  const list = playout.ros;
  const cur = seg ?? (idx >= 0 ? list[idx] : null);
  const next = idx >= 0 ? (list[idx + 1] ?? list[0]) : null;
  const later = idx >= 0 ? (list[idx + 2] ?? list[0]) : null;
  const onAir = !!machine && machine.state !== 'IDLE';
  const dp = E.daypartOf(nowMs) as string;
  const fresh = data.headlines;
  const tickerVisible = fresh.length > 0;
  // The stage fills its box edge to edge: layout runs in a virtual space of the box's own shape (see stageSize.ts).
  const shellRef = useRef<HTMLDivElement | null>(null);
  const [vsz, setVsz] = useState<StageSize>({ w: 1920, h: 1080 });
  useEffect(() => {
    const el = shellRef.current; if (!el) return undefined;
    const measure = (): void => { const n = stageVirtualSize(el.clientWidth, el.clientHeight); setVsz((p) => (p.w === n.w && p.h === n.h ? p : n)); };
    measure();
    if (typeof ResizeObserver === 'undefined') { window.addEventListener('resize', measure); return () => window.removeEventListener('resize', measure); }
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const VW = vsz.w;
  const portrait = isPortraitSize(vsz);
  const boxStyle = (r: Rect): React.CSSProperties => boxStyleIn(r, vsz.w, vsz.h);
  const lay0 = E.layoutFor('Off', vsz.w, vsz.h, tickerVisible) as { header: Rect; stage: Rect; panels: Rect[]; lowerThird: Rect; ticker: Rect; cam: Rect | null };
  // Wider side panels (about 38% of the width): the stage gives up the room the Recently Played list no longer needs. Only when the panels sit to the right of the stage.
  const lay = (() => {
    if (portrait) {
      // Phone held upright: header, stage, ONE big panel, NOW/LATER row, ticker, all stacked at full width (1080-wide design space).
      const W = vsz.w, H = vsz.h, pad = 10, hdrH = 64, tkH = lay0.ticker.h ? 52 : 0, ltH = 80;
      const ticker = { x: 0, y: H - tkH, w: W, h: tkH };
      const lowerThird = { x: 0, y: ticker.y - ltH - (tkH ? pad : 0), w: W, h: ltH };
      const top = hdrH + pad, bottom = lowerThird.y - pad;
      const stageH = Math.round((bottom - top - pad) * 0.46);
      const stage = { x: 0, y: top, w: W, h: stageH };
      const big = { x: 0, y: top + stageH + pad, w: W, h: bottom - (top + stageH + pad) };
      return { ...lay0, header: { x: 0, y: 0, w: W, h: hdrH }, stage, lowerThird, ticker, panels: [{ ...big, h: 0 }, big, big, big] };
    }
    const px = Math.min(...lay0.panels.map((r) => r.x));
    let base = lay0;
    if (px > lay0.stage.x) {
      const grow = Math.max(0, Math.min(150, Math.round(VW * 0.38) - (VW - px)));
      if (grow) base = { ...lay0, stage: { ...lay0.stage, w: lay0.stage.w - grow }, panels: lay0.panels.map((r) => ({ ...r, x: r.x - grow, w: r.w + grow })) };
    }
    const colTop = base.panels[0].y;
    const colBottom = base.lowerThird.y - 12;
    const gap = 14;
    const panel0 = { ...base.panels[0], h: 150 };
    const panelBig = { ...base.panels[1], y: colTop + 150 + gap, h: colBottom - (colTop + 150 + gap) };
    return { ...base, panels: [panel0, panelBig, panelBig, panelBig] };
  })();

  // Declassified Desk stories: near-date ones first, then the rest (see desk/onThisDay.ts). Click opens the story window.
  const deskStories = useDeskStories();
  const todayMD = (() => { const p = E.denverParts(nowMs) as { month: number; day: number }; return { month: p.month, day: p.day }; })();
  const rankedStories = useMemo(() => rankForToday(deskStories.filter((d) => isReadableTitle(d.headline)), todayMD), [deskStories, todayMD.month, todayMD.day]); // eslint-disable-line react-hooks/exhaustive-deps
  const [openStory, setOpenStory] = useState<{ item: DeskItem; label: string; el: HTMLElement | null } | null>(null);
  const [capHost, setCapHost] = useState<HTMLElement | null>(null);
  const [savedStories, setSavedStories] = useState<DeskItem[]>(() => loadSaved());
  const toggleStory = (item: DeskItem) => setSavedStories((list) => { const next = toggleSaved(list, item); saveSaved(next); return next; });

  // Music blocks end early/late; shift planned times by the real exit drift so every list agrees with the stage ticket.
  const drift = cur && cur.type === 'music' && machine?.musicExitMs ? machine.musicExitMs - cur.endMs : 0;
  const curName = cur && cur.type === 'podcast' ? cur.name : '';
  // Captions for news clips: the same Archive caption pipeline as the player; only TV News files match, everything else stays 'off'.
  const capPath = cur && cur.type === 'podcast' && cur.filler ? archivePathOf(cur.src) : undefined;
  const captionState = useCaptionTrack(capPath, () => playout.activeVideo() as HTMLVideoElement | null);
  // Old-time radio filler: episode number, air date, genre and synopsis from public/data/cbsrmt-episodes.json, matched by the playing Archive file.
  const otrInfo = useOtrEpisodeInfo(cur && cur.type === 'podcast' && cur.filler ? cur.src : undefined);
  const lineupAll = useMemo(() => buildLineup(list, drift), [list, drift]);
  const dayKeyNow = dayKeyAt(nowMs);
  const lineupRows = useMemo(() => rowsOfDay(lineupAll, nowMs), [lineupAll, dayKeyNow]); // eslint-disable-line react-hooks/exhaustive-deps
  const upRows = comingUp(list, nowMs, curName, drift);
  const upcomingPodcasts = (): string[] => upRows.map((r) => `~${r.label}`);
  const stillLines = stillToComeToday(list, nowMs, 5, drift);

  // Music block display: live song from the station's feed; library track from the block's real track list.
  const libTrack = playout.blockTrack;
  const recent = np.recent.slice(0, 3);
  const lastSongs: string[] = effSrc === 'Live 109' ? recent.map((r, i) => `${i + 1}. ${r.artist ? `${r.artist} – ` : ''}${r.title}`) : [];
  const availability: Record<string, boolean> = {
    Digest: data.digestLines.length > 0, Weather: data.weatherLines !== null, 'Last songs': false,
    'On this day': data.onThisDay !== null || data.archiveItems.length > 0 || rankedStories.length > 0, 'Live now': false, 'Homepage reel': false, 'Still to come': false,
    'Station ID card': true, 'Clock card': true,
  };
  // Other-app panels: built only from data the page already has; an area with nothing real to show is left out of the rotation.
  const ajnFeeds = useAjnFeeds();
  const ajnAudio = useMemo(() => (ajnFeeds.data?.items ?? []).filter((i) => i.mediaType === 'audio' && (i.feedId === 'Alex' || i.feedId === 'WarRoom' || i.feedId === 'SundayLive' || i.feedId === 'AJNHourlyAudio')), [ajnFeeds.data]);
  const bigTurn = Math.floor(nowMs / BIG_PANEL_DWELL_MS);
  const areaInputs: AreaInputs = {
    todayIso: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(nowMs)),
    turn: bigTurn,
    ajnAudio,
    newEpisodes: ed ? ed.shelves.new.map((e) => ({ showName: e.showName, title: e.title, publishedMs: e.publishedMs })) : [],
    stations: Object.keys(LIVE_STATIONS),
    liveStation: liveStationId && seg ? seg.musicStation : null,
    liveNow: np.current ? { artist: np.current.artist, title: np.current.title } : null,
    liveRecent: np.recent.map((r) => ({ artist: r.artist, title: r.title })),
    albums: (albums ?? []).map((a) => ({ t: a.t, g: a.g, n: a.tr.length })),
  };
  const areaTypesOn = availableAreas(areaInputs);
  const panelTypes = cur ? (E.pickPanels({ dwellSec: params.panelDwellSec, libraryUnreachable: !!machine?.libraryUnreachable && rankedStories.length === 0 && data.archiveItems.length === 0 }, PANEL_CATALOG, availability, dp, cur.type, nowMs) as string[]) : [];

  const whenLinesAll = nextAirings(list, nowMs, [
    { label: 'Alex Jones', re: /alex jones|infowars/i }, { label: 'Fox News', re: /fox news/i },
    { label: 'CNN', re: /\bcnn\b/i }, { label: 'BBC News', re: /\bbbc\b/i },
    { label: 'Coast to Coast', re: /coast to coast/i }, { label: 'Paul Harvey', re: /paul harvey/i },
  ], drift);
  // Shows that are outside the schedule window are noise on a board card: show only real upcoming times.
  const whenLines = whenLinesAll.filter((l) => !/not in the current schedule window/i.test(l));
  const wdName = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', weekday: 'long' }).format(new Date(nowMs));
  const nowLines = [
    `${new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', hour: 'numeric', minute: '2-digit' }).format(new Date(nowMs))} Denver`,
    `${wdName} · ${wdName === 'Saturday' || wdName === 'Sunday' ? 'Weekend' : 'Weekday'} · ${dp}`,
    ...lastSongs.slice(0, 3),
  ];
  const panelTitle = (t: string): string =>
    ({ 'Still to come': 'Tonight on AJN', 'Clock card': 'Now', 'Station ID card': 'When does it play', [LINEUP_TYPE]: "Today's Lineup · Denver time", 'Music library': 'From the Music Library' } as Record<string, string>)[t] ?? t;
  const panelLines = (type: string): string[] => {
    if (!cur) return [type];
    if (type === 'Show card' && otrInfo) return [cur.showName, `#${otrInfo.number} · Aired ${airedLabel(otrInfo.aired)}`, otrInfo.title, `${otrInfo.genre} · ${otrInfo.showType}`].filter(Boolean);
    if (type === 'Show card') return [cur.showName, [cur.networkTag, cur.publishedDate].filter(Boolean).join(' · ') || (next ? `Next: ${next.name}` : ''), cur.episodeTitle ?? ''].filter(Boolean);
    if (type === 'Digest') return data.digestLines;
    if (type === 'Weather') return data.weatherLines ?? ['Weather unavailable'];
    if (type === 'Last songs') return lastSongs.slice(0, 3);
    if (type === 'On this day') return data.onThisDay ? [`On this day · ${data.onThisDay.date}`, data.onThisDay.title, 'Library recording'] : [];
    if (type === 'Live now') return ['AJN Radio · Live 109', 'Classic Rock 109 · Classic Hits 109', cur.type === 'music' && effSrc === 'Live 109' ? `On air: ${cur.musicStation}` : 'Between podcasts'];
    if (type === 'Still to come') return stillLines;
    if (type === 'Station ID card') return whenLines.length ? whenLines : ['No listed show airs in the current schedule window'];
    if (type === 'Clock card') return nowLines;
    return [type];
  };
  const panelTag = (t: string): string => ({ 'Show card': 'SHOW META', 'On this day': 'LIBRARY', Weather: 'WEATHER', 'Live now': 'LIVE 109', 'Last songs': 'MUSIC LOG', Digest: 'DIGEST', 'Still to come': 'TODAY', [LINEUP_TYPE]: 'TV GUIDE', 'Fresh on AJN': 'AJN', 'New in Podcasts': 'PODCASTS', 'On the radio': 'RADIO', 'Music library': 'MUSIC' } as Record<string, string>)[t] ?? 'AJN';

  // The weather panel just left the screen: queue the next city now (its forecast and photo load while it is off screen).
  const prevBigType = useRef<string | null>(null);
  useEffect(() => {
    const t = lastPanels.current[1];
    if (prevBigType.current === 'Weather' && t !== 'Weather') setWeatherTurn((n) => n + 1);
    prevBigType.current = t;
  });

  // Banners (all truthful engine state).
  const banners: string[] = [];
  if (machine?.standbyNotReadyBanner) banners.push('STANDBY NOT READY');
  if (machine && (machine.skipLoadStarted || machine.fadeKind === 'music-skipped' || (machine.musicUnavailableUntilMs !== null && nowMs < machine.musicUnavailableUntilMs))) banners.push('MUSIC UNAVAILABLE - block skipped');
  if (pendingEd.current) banners.push("New edition ready: starts after this music block");

  const slate = !!machine?.slateOverlayUntilMs && nowMs < machine.slateOverlayUntilMs;

  const renderStage = (): React.ReactNode => {
    if (!cur) {
      const msg = edition.status === 'error' ? `Today's podcasts could not be loaded${edition.error ? ` (${edition.error})` : ''}.` : edition.status === 'degraded' ? "Today's podcasts are only partly available right now." : "Today's podcasts are being prepared…";
      return <div className="stage-main"><div className="stage-hero-center"><div className="meta-col"><div className="show-title fit-2">On Air</div><div className="episode-title">{msg}</div></div></div></div>;
    }
    if (cur.type === 'podcast') {
      const elapsed = Math.max(0, Math.min(cur.durationMs / 1000, (nowMs - cur.startMs) / 1000));
      const rem = Math.max(0, cur.durationMs / 1000 - elapsed);
      const p = cur.durationMs > 0 ? (elapsed / (cur.durationMs / 1000)) * 100 : 0;
      const ups = upcomingPodcasts();
      return (<>
        <div className="stage-main">
          <div className="stage-hero-center"><div className="cover-row">
            <div className="cover-box"><DeckPicture getEl={playout.activeVideo} fallback={<ShowArt label={cur.showName} mediaType="audio" src={cur.artUrl} className="h-full w-full" />} /></div>
            <div className="meta-col">
              <div className={`show-title ${fitClass(cur.showName)}`}>{cur.showName}</div>
              <div className="episode-title">{otrInfo ? otrInfo.title : cur.episodeTitle}</div>
              <div className="btn-row">
                {otrInfo && <span className="chip" data-testid="on-air-otr-number">Episode #{otrInfo.number}</span>}
                {otrInfo && <span className="chip">Aired {airedLabel(otrInfo.aired)}</span>}
                {otrInfo && <span className="chip otr-genre-chip">{otrInfo.genre} · {otrInfo.showType}</span>}
                {cur.filler && cur.tag && <span className="chip" data-testid="on-air-filler-tag">{cur.tag}</span>}
                {cur.filler && cur.clipDate && <span className="chip">{cur.tag === 'LATEST' ? 'Aired' : 'Recorded'} {cur.clipDate}</span>}
                {cur.networkTag && <span className={cur.networkTag === "REAL AMERICA'S VOICE" ? 'chip net-rav' : cur.networkTag === 'AJN NETWORK' ? 'chip net-ajn' : 'chip'}>{cur.networkTag}</span>}
                {cur.publishedDate && <span className="chip">Published {cur.publishedDate}</span>}
              </div>
              {otrInfo && <div className="otr-desc" data-testid="on-air-otr-desc">{otrInfo.description}{otrInfo.adapted && <span className="otr-adapted"> {otrInfo.adapted}.</span>}</div>}
              <div className="meta-subline">Segment {cur.index} of {list.length}</div>
            </div>
          </div>
          <OnAirCaptions state={captionState} /></div>
          <div className="stage-bottom">
            <div className="progress-wrap">
              <div className="progress-track"><div className={playout.deadSince !== null && nowMs - playout.deadSince > 2500 ? 'progress-fill no-audio-bar' : onAir ? 'progress-fill on-air-bar' : 'progress-fill'} style={{ width: `${p.toFixed(1)}%` }} /></div>
              <div className="progress-times"><span>Elapsed {mmss(elapsed)}</span><span>Remaining {remainingLabel(rem, mmss)}</span></div>
            </div>
            {next && <div className={machine?.state === 'CROSSFADING' ? 'plays-next-ticket blending-ticket' : 'plays-next-ticket'}><span>Plays next: {next.name}</span><span className="ticket-time">{hms(next.startMs)}</span></div>}
          </div>
        </div>
        <div className="stage-side" style={{ background: '#111622', borderLeft: '2px solid #38bdf8', padding: '16px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div className="side-heading" style={{ color: '#38bdf8', borderColor: '#1e293b' }}><span>Coming up</span></div>
          <div className="transcript-lines" style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0, overflow: 'hidden' }}>
            {upRows.length ? upRows.map((r) => (
              <div key={r.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', minWidth: 0, background: '#0a0e14', border: '1px solid #1e293b', padding: '8px 10px', borderRadius: '8px' }}>
                <span style={{ fontFamily: 'monospace', color: '#38bdf8', fontWeight: 700, flexShrink: 0, fontSize: '13px' }}>{hmLabel(r.startMs)}</span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '13px', color: '#f8fafc', minWidth: 0, flex: 1, textAlign: 'left' }}>{r.name}</span>
              </div>
            )) : <div className="transcript-line single"><span>Nothing scheduled after this</span></div>}
          </div>
          <OnAirControls playout={playout} />
        </div>
      </>);
    }
    // Music block
    const exitMs = machine?.musicExitMs ?? cur.endMs;
    const elapsedMs = Math.max(0, nowMs - cur.startMs);
    const blockDur = Math.max(1, (exitMs - cur.startMs) / 1000);
    const el = Math.max(0, Math.min(blockDur, elapsedMs / 1000)), rem = Math.max(0, blockDur - el);
    const musics = list.filter((x) => x.type === 'music');
    const blockNum = Math.max(1, musics.findIndex((x) => x.id === cur.id) + 1);
    const live = effSrc === 'Live 109';
    // Live music leaves at the first song change after 5:30; until one is seen the exit time is only the latest possible one, so say "by".
    const exitBy = live && (machine?.musicExitReason ?? '') === 'hard_timer_max';
    const title = live ? (np.current?.title ?? (np.state === 'none' ? 'No song right now' : cur.musicStation ?? 'Live 109')) : (libTrack?.title ?? 'Library music');
    const artist = live ? (np.current?.artist ?? (np.state === 'none' ? 'Talk, news or ad break' : 'Live 109')) : (libTrack?.artist || 'Library');
    return (<>
      <div className="stage-main" style={{ background: '#0d1117', borderLeft: '2px solid #e06d3b', padding: '16px', minWidth: 0 }}>
        <div className="stage-hero-center"><div className="hero-stack"><div className="cover-row">
          <div className="cover-box"><DeckPicture getEl={playout.activeVideo} fallback={<>{live && np.current?.artUrl ? <img key={np.current.artUrl} src={np.current.artUrl} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <ShowArt label={live ? (cur.musicStation ?? '109') : 'Library'} mediaType="audio" src={live ? STATION_LOGO : undefined} bigIcon className="h-full w-full" />}</>} /></div>
          <div className="meta-col">
            <div className={`show-title ${fitClass(title)}`}>{title}</div>
            <div className="episode-title">{artist}</div>
            <div className="btn-row"><span className="chip">{live ? cur.musicStation : 'Library'}</span><span className="chip">Exit {exitBy ? 'by ' : ''}{hms(exitMs)}</span><span className="chip">Block {blockNum} of {musics.length}</span></div>
            <div className="meta-subline">Segment {cur.index} of {list.length}</div>
          </div>
        </div>
        <OnAirSpectrum analyser={playout.analyser} state={playout.meterState} playing={onAir} deadSec={playout.deadSince !== null ? Math.max(0, Math.round((nowMs - playout.deadSince) / 1000)) : null} />
        </div></div>
        <div className="stage-bottom">
          <div className="progress-wrap">
            <div className="progress-track"><div className={playout.deadSince !== null && nowMs - playout.deadSince > 2500 ? 'progress-fill no-audio-bar' : onAir ? 'progress-fill on-air-bar' : 'progress-fill'} style={{ width: `${((el / blockDur) * 100).toFixed(1)}%` }} /></div>
            <div className="progress-times"><span>Elapsed {mmss(el)}{playout.deadSince !== null && nowMs - playout.deadSince > 2500 ? ' · NO AUDIO' : ''}</span><span>Exit in {remainingLabel(rem, mmss)}</span></div>
          </div>
          {next && <div className={machine?.state === 'CROSSFADING' ? 'plays-next-ticket blending-ticket' : 'plays-next-ticket'}><span>Plays next: {next.name}</span><span className="ticket-time">{exitBy ? 'by ' : ''}{hms(exitMs)}</span></div>}
        </div>
      </div>
      <div className="stage-side" style={{ background: '#111622', borderLeft: '2px solid #38bdf8', padding: '16px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div className="side-heading" style={{ color: '#38bdf8', borderColor: '#1e293b' }}><span>{live ? 'Recently Played' : 'This block'}</span></div>
        <div className="transcript-lines side-recent" style={{ minWidth: 0 }}>
          {live
            ? (recent.length ? recent.map((r, i) => <div key={`${r.artist}|${r.title}|${i}`} className={r.artUrl ? 'transcript-line two-line has-art' : 'transcript-line two-line'} style={{ minWidth: 0 }}>{r.artUrl && <img className="row-art" src={r.artUrl} alt="" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}<div className="row-text" style={{ minWidth: 0 }}><span>{r.title}</span><span className="sub">{r.artist}</span></div></div>) : <div className="transcript-line single"><span>Song list unavailable</span></div>)
            : (playout.blockTracks.length ? playout.blockTracks.slice(0, 3).map((t, i) => <div key={`${t.src}|${i}`} className="transcript-line two-line" style={{ minWidth: 0 }}><span>{t.title}</span><span className="sub">{t.artist || t.album}</span></div>) : <div className="transcript-line single"><span>Library tracks unavailable</span></div>)}
        </div>
        <div className="side-heading side-heading-sm" style={{ color: '#38bdf8', borderColor: '#1e293b' }}><span>Coming up</span></div>
        <div className="upnext-lines" style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 }}>
          {upRows.length ? upRows.map((r) => (
            <div key={r.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', minWidth: 0, background: '#0a0e14', border: '1px solid #1e293b', padding: '8px 10px', borderRadius: '8px' }}>
              <span style={{ fontFamily: 'monospace', color: '#38bdf8', fontWeight: 700, flexShrink: 0, fontSize: '13px' }}>{hmLabel(r.startMs)}</span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '13px', color: '#f8fafc', minWidth: 0, flex: 1, textAlign: 'left' }}>{r.name}</span>
            </div>
          )) : <div className="upnext-line">Nothing scheduled after this</div>}
        </div>
        <OnAirControls playout={playout} />
      </div>
    </>);

  };

  // Bottom row: NOW stays; the other two panels snap through the rest of today's daypart (after the three "Coming up" shows). Nothing left in the daypart: plain NEXT / LATER.
  const rest = daypartRest(list, nowMs, curName, drift);
  const rs = cycleStart(nowMs, rest.length, 2);
  const restPills = rest.length ? [rest[rs], rest.length > 1 ? rest[(rs + 1) % rest.length] : null].filter((r): r is NonNullable<typeof r> => !!r) : [];
  const ltKey = `${cur?.name ?? ''}|${next?.name ?? ''}|${later?.name ?? ''}|${restPills.map((r) => r.label).join('|')}`;
  const lt = useMarquee({ contentKey: ltKey });

  const tickerText = fresh.map((h) => `${h.text} [${E.relativeAge(h.publishedMs, nowMs)}]`).join('   •   ');
  const tickerSecs = Math.max(45, Math.round(tickerText.length * 0.28));
  const tickerSpeed = useTickerSpeed(tickerText);
  const gateVisible = !onAir;
  // The day must be settled before audio starts: waiting for today's podcasts and the filler pool, so a day never begins on a stand-in schedule that is replaced a moment later.
  const settling = edition.status === 'loading' || filler.status === 'loading';
  const plannerReady = !wantPlanner || !!plannerBuild?.ok;
  const canStart = list.length > 0 && !settling;
  // No playable edition (server still building after a restart): keep asking every 10 s so nobody is stranded on the start screen.
  useEffect(() => {
    if (canStart || edition.status === 'loading') return undefined;
    const id = window.setInterval(() => edition.refresh(), 10_000);
    return () => window.clearInterval(id);
  }, [canStart, edition.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const gateReason = edition.status === 'error' ? `Today's podcasts could not be loaded${edition.error ? ` (${edition.error})` : ''}.`
    : edition.status === 'degraded' ? `The server has no playable podcast edition yet (status: degraded${ed ? ', edition has no episodes' : ', no edition returned'}). It builds a new one each Denver day after its feeds refresh.`
    : edition.status === 'building' ? "The server is still building today's podcast edition."
    : edition.status === 'ok' ? "The server returned an edition with no playable episodes."
    : "Loading today's podcasts…";
  const gateFiller = filler.status === 'error' ? ` Backfill clips could not be loaded (${filler.error ?? 'unknown'}).` : '';
  // Loading and error reporting is a toast, not a screen: the page stays visible and usable while it waits.
  const toast = useToast();
  const stale = edition.staleFeeds.length > 0 ? ` Feeds not refreshed: ${edition.staleFeeds.slice(0, 4).join(', ')}${edition.staleFeeds.length > 4 ? ` and ${edition.staleFeeds.length - 4} more` : ''}.` : '';
  useEffect(() => {
    if (!active || canStart) { toast.dismiss('onair-edition'); return; }
    if (edition.status === 'error' || edition.status === 'degraded') toast.push({ id: 'onair-edition', tone: 'error', message: `${gateReason}${stale}`, action: { label: 'Check again', onClick: () => edition.refresh() } });
    else toast.push({ id: 'onair-edition', tone: 'loading', message: gateReason });
  }, [active, canStart, edition.status, gateReason, stale]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (active && albumsFailed) toast.push({ id: 'onair-library', tone: 'error', message: 'Library music could not be loaded, so there is no backup if the live station fails.' });
    else toast.dismiss('onair-library');
  }, [active, albumsFailed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (active && playout.startError) toast.push({ id: 'onair-start', tone: 'error', message: `Start failed: ${playout.startError}`, action: { label: 'Try again', onClick: () => playout.start() } });
    else toast.dismiss('onair-start');
  }, [active, playout.startError]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { toast.dismiss('onair-edition'); toast.dismiss('onair-library'); toast.dismiss('onair-start'); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const view = (
    <div className="onair-root" data-testid="on-air-page">
      {edition.notice && (
        <div className="onair-bar">
          <span>{edition.notice.count} new episode{edition.notice.count === 1 ? '' : 's'} published</span>
        </div>
      )}
      <div className="screen-shell" ref={shellRef}>
        <div className="screen-frame" data-daypart={dp} data-orient={portrait ? 'portrait' : 'wide'}>
          <div className="frame-box frame-header" style={boxStyle(lay.header)}>
            <div className="hdr-left"><span className={onAir ? 'on-air-dot live' : 'on-air-dot'} /><span className="hdr-brand">AJN ON AIR</span></div>
            <div className="hdr-center"><span className="hdr-clock-display">{hms(nowMs)} MT</span><span className="chip">{dp}</span></div>
            <div className="hdr-right">{cur && <span className="chip">Segment {cur.index} of {list.length}</span>}<span className="chip">{machine?.blockSourceOverride ? `${machine.musicSource} -> ${machine.blockSourceOverride} (failover)` : (machine?.musicSource ?? params.musicSource)}</span>
              <button type="button" className="chip" disabled={onAir} title={plannerActive ? 'Today is planned by the 24-hour day planner. Click to switch to the classic run of show (reloads).' : (wantPlanner ? `Classic run of show: ${plannerBuild?.reason ?? 'planner not ready'}. Click to turn the day planner off (reloads).` : 'Day planner is off. Click to turn it on (reloads).')}
                onClick={() => { try { localStorage.setItem(PLANNER_KEY, wantPlanner ? '0' : '1'); } catch { /* storage blocked */ } window.location.reload(); }}>{plannerActive ? 'Day planner' : wantPlanner ? 'Classic (planner waiting)' : 'Classic'}</button>
              {playout.musicBackup && <span className="chip rose-chip" role="status">{playout.musicBackup.message}</span>}</div>
          </div>
          <div className="frame-box frame-stage" style={boxStyle(lay.stage)}>
            <div className="stage-top-row">
              <div className="btn-row"><span className={onAir ? 'chip on-air-chip' : 'chip'}>{onAir && cur ? cur.type.toUpperCase() : 'IDLE'}</span>{cur && cur.editionTag && cur.editionTag !== 'TODAY' && <span className="chip">{cur.editionTag}</span>}</div>
              <div className="blend-overlay">
                {machine?.blockSourceOverride && <span className="chip">{machine.musicSource} -&gt; {machine.blockSourceOverride} (failover)</span>}
                {machine?.state === 'CROSSFADING' && <><span className="chip on-air-chip">BLENDING</span>{next && <span className="chip">Next: {next.name}</span>}</>}
              </div>
            </div>
            <div className={banners.length ? 'stage-banner visible' : 'stage-banner'} role="status">{banners.join(' | ')}</div>
            <div className="stage-body">
              {renderStage()}
              {slate && <div className="slate-overlay"><div className="slate-kicker">INTERMISSION · STATION ID</div><div className="slate-title">AJN — {dp}</div><span className="chip rose-chip">VISUAL ONLY · NO AUDIO</span></div>}
            </div>
          </div>
          {[0, 1, 2, 3].map((pi) => {
            // Slots B, C and D are one larger panel that crossfades through their content (the engine still picks what each lane offers).
            if (pi >= 2 || (portrait && pi === 0)) return null;
            const bigTypes = [1, 2, 3].map((k) => panelTypes[k]).filter((t): t is string => !!t);
            const bigStep = Math.floor(nowMs / BIG_PANEL_DWELL_MS);
            const storiesOn = rankedStories.length > 0 || data.archiveItems.length > 0;
            /* Even turns are stories ("On this day"). The turns between them cycle through lineup, weather, other-app panels and a board card (see bigPanelPlan.ts);
               each group walks its own list, so nothing repeats back to back. With no stories every turn is one of those. */
            const type = pi === 0 ? panelTypes[0] : bigPanelAt(bigStep, {
              story: storiesOn ? 'On this day' : null,
              lineup: lineupRows.length > 0 ? LINEUP_TYPE : null,
              weather: availability.Weather ? 'Weather' : null,
              board: bigTypes.filter((t) => t !== 'On this day' && t !== 'Weather'),
              areas: areaTypesOn,
            });
            const rect = pi === 0 ? lay.panels[0] : lay.panels[1];
            const changed = lastPanels.current[pi] !== null && lastPanels.current[pi] !== type;
            lastPanels.current[pi] = type ?? null;
            if (!type || !cur) return <div key={pi} className="frame-box frame-panel" style={boxStyle(rect)} />;
            const compact = rect.h < 200;
            const lines = panelLines(type);
            const lockedA = pi === 0 && cur.type === 'podcast' && type === 'Show card';
            const photo = type === 'Weather' ? data.weatherPhoto : null;
            const hasLib = type === 'On this day' && (data.archiveItems.length > 0 || rankedStories.length > 0);
            const moveText = false; /* text stays in the panel body, readable */ // // the small text goes up into the header line; the body is left for the picture
            const countdown = pi === 0 ? (lockedA ? 'LOCKED' : `changes in ${E.panelChangesInSec(0, nowMs, params.panelDwellSec)} s`) : `changes in ${Math.max(1, Math.ceil((BIG_PANEL_DWELL_MS - (nowMs % BIG_PANEL_DWELL_MS)) / 1000))} s`;
            return (
              <div key={`${pi}-${type}`} className={`frame-box frame-panel${pi === 1 ? ' frame-panel-big' : ''}${changed ? ' panel-fade' : ''}${photo ? ' has-photo' : ''}`} data-kind={kindForPanel(type)} style={photo ? ({ ...boxStyle(rect), '--photo': `url("${photo.url}")` } as React.CSSProperties) : boxStyle(rect)}>
                <div className="panel-hdr"><span className="panel-title">{hasLib ? 'From the Library · On This Day' : panelTitle(type)}</span>{hasLib && pi === 1 ? <span className="panel-caption" ref={setCapHost} /> : null}{moveText ? <span className="panel-caption"><span title={lines.join(' · ')}>{lines.join(' · ')}</span></span> : null}<span className="panel-countdown">{countdown}</span></div>
                <div className="panel-body">
                  {moveText
                    ? (photo || !cur.artUrl ? null : <div className="panel-art"><img src={cur.artUrl} alt="" referrerPolicy="no-referrer" /></div>)
                    : hasLib
                    ? <div className="panel-lines arch-lines"><ArchiveOnThisDay headlines={data.newsItems} items={data.archiveItems} rush={data.onThisDay} stories={rankedStories} nowMs={nowMs} compact={compact} big={pi === 1} captionHost={pi === 1 ? capHost : null} onOpenStory={(item, label, el) => setOpenStory({ item, label, el })} /></div>
                    : isAreaType(type)
                      ? <div className="panel-lines area-lines"><AroundTheApp panel={areaPanel(type, areaInputs)} /></div>
                    : type === LINEUP_TYPE
                      ? <div className="panel-lines lineup-lines"><TodaysLineup rows={lineupRows} nowMs={nowMs} turnStartMs={Math.floor(nowMs / BIG_PANEL_DWELL_MS) * BIG_PANEL_DWELL_MS} /></div>
                    : type === 'Digest'
                      ? <div className="panel-lines pc-lines"><PanelCarousel items={lines.map((l) => l.replace(/^[•\s]+/, ''))} nowMs={nowMs} /></div>
                      : <div className={`panel-lines${type === 'Show card' ? ' pl-show' : ''}`}>{(compact && type === 'Show card' ? [lines[0], lines[2] ?? lines[1]] : lines.slice(0, compact ? 2 : lines.length)).map((l, i) => <div key={i} className="panel-line-item">{l}</div>)}</div>}
                  {!compact && <div className="panel-tags"><span className="role-tag">{hasLib ? 'LIBRARY' : panelTag(type)}</span>{photo && <a className="photo-credit" href={photo.pageUrl} target="_blank" rel="noopener noreferrer">Photo: {photo.author} · {photo.license}</a>}</div>}
                </div>
              </div>
            );
          })}
          <div className="frame-box frame-lower-third" style={boxStyle(lay.lowerThird)}>
            <div className="lt-marquee" ref={lt.viewportRef} data-still={lt.reducedMotion ? 'true' : 'false'} data-testid="lt-marquee" tabIndex={lt.reducedMotion && lt.overflowing ? 0 : undefined} aria-label={lt.reducedMotion && lt.overflowing ? 'Now, next and later (scroll sideways to read all)' : undefined} {...lt.viewportProps}>
              <div className="lt-pills" ref={lt.trackRef}>
                <span className="lt-pill lt-now"><strong>NOW</strong><span>{cur?.name ?? '—'}</span></span>
                {restPills.length
                  ? restPills.map((r, k) => <span key={`${k}-${r.key}`} className="lt-pill lt-snap"><strong>LATER</strong><span>{r.label}</span></span>)
                  : <><span className="lt-pill"><strong>NEXT</strong><span>{next?.name ?? '—'}</span></span><span className="lt-pill"><strong>LATER</strong><span>{later?.name ?? '—'}</span></span></>}
              </div>
            </div>
          </div>
          {tickerVisible && (
            <div className="frame-box frame-ticker" style={boxStyle(lay.ticker)}>
              <button type="button" className="ticker-label ticker-speed-btn" onClick={tickerSpeed.cycle} aria-label={`Headlines speed: ${tickerSpeed.label}. Click to change.`} title={`Speed: ${tickerSpeed.label} (click to change)`} data-testid="ticker-speed">HEADLINES{tickerSpeed.step > 0 && <span className="ticker-speed-tag">{tickerSpeed.label}</span>}</button>
              <div className="ticker-viewport"><span ref={tickerSpeed.trackRef} className="ticker-track onair-ticker" style={{ animationDuration: `${tickerSpeed.secs ?? tickerSecs}s` }}>{tickerText}   •   {tickerText}</span></div>
            </div>
          )}
          {gateVisible && (
            <div className="gate-banner" role="region" aria-label="Start On Air" data-testid="on-air-gate">
              <span className="role-tag">AUDIO ONLY</span>
              <span className="gate-banner-text">{canStart ? (plannerReady ? 'Click Start to let this page play audio.' : `The day planner is not available (${plannerBuild?.reason ?? 'no reason given'}). Start plays the Classic run of show.`) : 'Waiting for today\'s podcasts…'}</span>
              {!canStart && <button type="button" onClick={() => edition.refresh()} data-testid="on-air-retry">Check again</button>}
              <button type="button" disabled={!canStart} onClick={() => playout.start()} data-testid="on-air-start">{canStart ? 'Start On Air' : 'Loading…'}</button>
            </div>
          )}
        </div>
      </div>
      {initial.debug && machine && (
        <div className="onair-debug" data-testid="on-air-debug">
          {`state=${machine.state} seg=${machine.segmentId} deckA=${machine.decks.A.volume.toFixed(2)}/${machine.decks.A.readyState} deckB=${machine.decks.B.volume.toFixed(2)}/${machine.decks.B.readyState} mode=${machine.volumeMode} transitions=${machine.transitions}\n`}
          {cur ? `why: ${cur.why ?? '-'}${cur.startOffsetSec ? ` · from ${cur.startOffsetSec}s` : ''}\n` : ''}
          {playout.logRing.slice(-12).map((l) => `${l.at} ${l.msg}`).join('\n')}
        </div>
      )}
      {openStory ? <StoryWindow item={openStory.item} dateLabel={openStory.label} returnFocus={openStory.el} onClose={() => setOpenStory(null)} saved={isSaved(savedStories, openStory.item.id)} onToggleSave={() => toggleStory(openStory.item)} /> : null}
    </div>
  );
  // Clean view renders straight under <body> so no animated or transformed page ancestor can offset it from the window.
  return view;
}
