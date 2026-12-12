import { ErrorBoundary } from './components/ErrorBoundary';
import { isWallStation, lastWallStation, type WallStationId } from './walls/stations';
import { lazy, Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Destination, NowPlayingMedia, RecentlyPlayedItem, PlayProgramCallback } from './types';
import { Navigation } from './components/Navigation';
import { HomeView } from './components/HomeView';
import { TvGuideView } from './components/TvGuideView';
import { TodayView } from './components/TodayView';
import { ShowDrawersView } from './components/ShowDrawersView';
import { PlayerView } from './components/PlayerView';
import { LibraryView } from './components/LibraryView';
import { SearchView } from './components/SearchView';
import { NewsTabs as RumbleNewsWall } from './components/NewsTabs';
import { RadioView } from './components/RadioView';
import { DevModeView } from './components/DevModeView';
import { WatchLaterView } from './components/WatchLaterView';
import { MiniPlayerDock, IdleDock } from './components/MiniPlayerDock';
import { MainGuideReturn } from './mainGuide/MainGuideReturn';
import { RadioDock } from './components/RadioDock';
import { StartGuide } from './startGuide/StartGuide';
import { loadStartGuidePref, shouldAutoOpen } from './startGuide/startGuideState';
import { SyncedVideoPip } from './components/SyncedVideoPip';
import { useAvSyncRecorder } from './hooks/useAvSync';
import { toPlayableSrc } from './utils/playableSrc';
import { bridgeSrc } from './utils/mediaRoute';
import { HistoryView } from './components/HistoryView';
import { HistoryEntry, loadHistory, saveHistory, recordPlay, updateHistoryProgress, removeHistoryEntry } from './utils/historyStore';
import { FavoriteMedia, loadMediaFavorites, saveMediaFavorites, toggleFavorite, isFavorite as isMediaFavorite } from './utils/mediaFavorites';
import { addWatchLater, isInWatchLater, loadWatchLater, moveWatchLater, nudgeWatchLater, progressAction, removeWatchLater, saveWatchLater, type WatchLaterItem } from './utils/watchLater';
import { useRadioFavorites, toggleRadioFavorite } from './utils/radioFavorites';
import { useCloudSync } from './hooks/useCloudSync';
import { buildSuggestCandidates, addRecentSearch, loadRecentSearches, saveRecentSearches } from './utils/suggest';
import { loadLastView, saveLastView, VALID_DESTINATIONS } from './nav/lastView';
import type { CubeArticle } from './news-cube/adapter';
import { AjnAppearanceProvider } from './components/ajn-platform-redesign/AppearanceProvider';
import { ToastProvider } from './components/toast/ToastProvider';
import { InfoModal } from './components/InfoModal';

const WeatherView = lazy(() => import('./components/WeatherView').then((m) => ({ default: m.WeatherView })));
const NewsCubePage = lazy(() => import('./news-cube/NewsCubePage'));
const OnAirPage = lazy(() => import('./onair/OnAirPage'));
const WallsPage = lazy(() => import('./walls/WallsPage'));
const MainGuidePage = lazy(() => import('./mainGuide/MainGuidePage'));
const DeskView = lazy(() => import('./desk/DeskView'));

const RECENTLY_PLAYED_STORAGE_KEY = 'ajn.recentlyPlayed.v1';
const RECENTLY_PLAYED_LIMIT = 5;
const RESTORE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** The last audio item, ready but NOT playing, so a phone/Bluetooth Play press or one tap continues it after the app was
 *  closed or killed (e.g. the car was switched off). Null when there is none or it is older than a day. */
/** Live radio has no timeline: a saved "seconds listened" must never be used as a seek position. */
const isLiveRadioItem = (m: { channelId?: string; programId?: string; isLive?: boolean }): boolean =>
  Boolean(m.isLive) || String(m.channelId ?? '').startsWith('radio:') || String(m.programId ?? '').includes(':live:');

function restoreLastAudio(): NowPlayingMedia | null {
  const last = readRecentlyPlayed().find((i) => i.mediaType === 'audio' && Date.now() - i.updatedAt < RESTORE_MAX_AGE_MS);
  if (!last) return null;
  if (isLiveRadioItem(last)) return { ...last, startAtSeconds: undefined, restoredPaused: true };
  let at = last.progressSeconds;
  try {
    const saved = Number.parseFloat(window.localStorage.getItem(`ajn-playback-position:${last.programId ?? bridgeSrc(last.src)}`) ?? '');
    if (Number.isFinite(saved) && saved > 0) at = saved;
  } catch { /* storage unavailable: use the stored progress */ }
  return { ...last, startAtSeconds: at > 5 ? at : undefined, restoredPaused: true };
}

/** /bannedvideo (no hash) opens News; NewsTabs selects the BANNED VIDEO tab. */
function isBannedVideoPath(): boolean {
  return typeof window !== 'undefined' && /\/bannedvideo\/?$/i.test(window.location.pathname);
}

function getDestinationFromHash(): Destination {
  if (typeof window === 'undefined') return 'home';
  const hash = window.location.hash.replace('#', '').split('?')[0].toLowerCase();
  if (!hash && isBannedVideoPath()) return 'news';
  switch (hash) {
    case 'tv-guide':
    case 'guide':
    case 'epg': return 'tv-guide';
    case 'player':
    case 'watch': return 'player';
    case 'library':
    case 'archive': return 'library';
    case 'search': return 'search';
    case 'today': return 'today';
    case 'history': return 'history';
    case 'watch-later': return 'watch-later';
    case 'news':
    case 'rumble':
    case 'bannedvideo': return 'news';
    case 'news-cube': return 'news-cube';
    case 'shows': return 'shows';
    case 'weather': return 'weather';
    case 'on-air':
    case 'onair': return 'on-air';
    case 'walls':
    case 'wall': return lastWallStation();
    case 'music-wall':
    case 'musicwall': return 'music-wall';
    case 'hearings':
    case 'hearing':
    case 'capitol-hill': return 'hearings';
    case 'classic-tv':
    case 'classictv':
    case 'tc-classics': return 'classic-tv';
    case 'british-tv':
    case 'britishtv':
    case 'british': return 'british-tv';
    case 'canadian-tv':
    case 'canadiantv':
    case 'canadian': return 'canadian-tv';
    case 'tucker-tv':
    case 'tuckertv':
    case 'tucker': return 'tucker-tv';
    case 'retro-tv':
    case 'retrotv':
    case 'retro': return 'retro-tv';
    case 'main-guide':
    case 'mainguide':
    case 'guide-plus': return 'main-guide';
    case 'desk':
    case 'declassified': return 'desk';
    case 'radio':
    case 'ajn-radio': return 'radio';
    case 'dev':
    case 'developer':
    case 'diagnostics': return 'dev';
    default: return 'home';
  }
}

function getInitialView(): { destination: Destination; fromStorage: boolean } {
  if (typeof window === 'undefined' || window.location.hash || isBannedVideoPath()) {
    return { destination: getDestinationFromHash(), fromStorage: false };
  }
  const saved = loadLastView(VALID_DESTINATIONS);
  if (!saved) return { destination: 'home', fromStorage: false };
  const destination = saved.destination === 'player' || saved.destination === 'dev'
    ? 'home' : saved.destination as Destination;
  return { destination, fromStorage: true };
}

function mediaIdentity(media: Pick<NowPlayingMedia, 'src' | 'archivePath' | 'programId' | 'sourceId' | 'assetId'>): string {
  return media.assetId || media.programId || media.sourceId || media.archivePath || media.src;
}

function normalizeRecentlyPlayed(value: unknown): RecentlyPlayedItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is RecentlyPlayedItem => Boolean(item && typeof item === 'object' && 'id' in item && 'title' in item && 'src' in item))
    .map((item) => ({
      ...item,
      progressSeconds: Number.isFinite(item.progressSeconds) && item.progressSeconds >= 0 ? item.progressSeconds : 0,
      updatedAt: Number.isFinite(item.updatedAt) ? item.updatedAt : Date.now(),
    }))
    .filter((item, index, items) => items.findIndex((candidate) => candidate.id === item.id) === index)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, RECENTLY_PLAYED_LIMIT);
}

function readRecentlyPlayed(): RecentlyPlayedItem[] {
  if (typeof window === 'undefined') return [];
  try {
    return normalizeRecentlyPlayed(JSON.parse(window.localStorage.getItem(RECENTLY_PLAYED_STORAGE_KEY) || '[]'));
  } catch {
    return [];
  }
}

function writeRecentlyPlayed(items: RecentlyPlayedItem[]): void {
  try {
    window.localStorage.setItem(RECENTLY_PLAYED_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Storage may be unavailable; playback remains unaffected.
  }
}

export default function App() {
  const [radioTopOpen, setRadioTopOpen] = useState(false);
  const [initialView] = useState(getInitialView);
  const [destination, setDestination] = useState<Destination>(initialView.destination);
  // One dialog at a time: opening the Start Guide closes the App status dialog and the other way round, so they can never stack.
  const [activeModal, setActiveModal] = useState<'guide' | 'info' | null>(() => (typeof window !== 'undefined' && shouldAutoOpen(loadStartGuidePref(), Boolean(window.location.hash)) ? 'guide' : null));
  const startGuideOpen = activeModal === 'guide';
  const infoOpen = activeModal === 'info';
  const openStartGuide = useCallback(() => setActiveModal('guide'), []);
  const closeStartGuide = useCallback(() => setActiveModal((m) => (m === 'guide' ? null : m)), []);
  const openInfo = useCallback(() => setActiveModal('info'), []);
  const closeInfo = useCallback(() => setActiveModal((m) => (m === 'info' ? null : m)), []);
  const [hasVisitedTvGuide, setHasVisitedTvGuide] = useState(initialView.destination === 'tv-guide');
  // New page = start at the top. The TV Guide restores its own saved scroll position, so leave it alone.
  useEffect(() => {
    if (destination !== 'tv-guide') window.scrollTo(0, 0);
  }, [destination]);
  const [nowPlaying, setNowPlaying] = useState<NowPlayingMedia | null>(() => restoreLastAudio());
  const [externalSearch, setExternalSearch] = useState<{ q: string; n: number }>({ q: '', n: 0 });
  const [recentlyPlayed, setRecentlyPlayed] = useState<RecentlyPlayedItem[]>(() => readRecentlyPlayed());
  const recentlyPlayedRef = useRef(recentlyPlayed);
  recentlyPlayedRef.current = recentlyPlayed;
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [favorites, setFavorites] = useState<FavoriteMedia[]>(() => loadMediaFavorites());
  const [watchLaterEntries, setWatchLaterEntries] = useState<WatchLaterItem[]>(() => loadWatchLater());
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());

  // History is written at most once a second: playback progress updates it every few seconds.
  useEffect(() => {
    const t = window.setTimeout(() => saveHistory(history), 1000);
    return () => window.clearTimeout(t);
  }, [history]);
  useEffect(() => { saveMediaFavorites(favorites); }, [favorites]);
  useEffect(() => { saveWatchLater(watchLaterEntries); }, [watchLaterEntries]);
  useEffect(() => { saveRecentSearches(recentSearches); }, [recentSearches]);
  useEffect(() => {
    const flush = () => saveHistory(history);
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [history]);
  const sync = useCloudSync({ favorites, setFavorites, history, setHistory });
  const suggestCandidates = useMemo(
    () => buildSuggestCandidates(recentSearches, favorites.map((f) => f.title), history.map((h) => h.title)),
    [recentSearches, favorites, history],
  );
  const recordSearch = useCallback((q: string) => setRecentSearches((l) => addRecentSearch(l, q)), []);

  useEffect(() => {
    if (initialView.fromStorage) {
      window.location.hash = initialView.destination === 'home' ? '' : `#${initialView.destination}`;
    }
  }, [initialView]);

  useEffect(() => {
    writeRecentlyPlayed(recentlyPlayed);
  }, [recentlyPlayed]);

  const navigateTo = useCallback((dest: Destination) => {
    if (dest === 'walls') dest = lastWallStation();   // the one WALLS menu item opens the station used last
    setDestination(dest);
    if (dest === 'tv-guide') setHasVisitedTvGuide(true);
    if (dest !== 'player' && dest !== 'dev') saveLastView({ destination: dest });
    if (typeof window !== 'undefined') window.location.hash = dest === 'home' ? '' : `#${dest}`;
  }, []);

  useEffect(() => {
    const handleHashChange = () => {
      const dest = getDestinationFromHash();
      setDestination(dest);
      if (dest === 'tv-guide') setHasVisitedTvGuide(true);
      if (dest !== 'player' && dest !== 'dev') saveLastView({ destination: dest });
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const stayOnPageRef = useRef(false);
  const handlePlayProgram = useCallback<PlayProgramCallback>((
    archivePath, title, subtitle, mediaType, channelId, guideId, programId, sourceId, assetId, startAtSeconds, bufferMetadata
  ) => {
    const rawReference = String(archivePath ?? '').trim();
    if (!rawReference) {
      console.warn('[AJN Playback] refused empty media reference', { title, channelId, guideId, programId, assetId });
      return;
    }

    const constructedSrc = toPlayableSrc(rawReference);
    const inferredMediaType = mediaType || (
      rawReference.toLowerCase().endsWith('.mp3') || rawReference.toLowerCase().includes('audio') ? 'audio' : 'video'
    );

    const id = mediaIdentity({
      src: constructedSrc,
      archivePath: rawReference,
      programId,
      sourceId,
      assetId,
    });

    const nextRecentlyPlayed: RecentlyPlayedItem = {
      id,
      src: constructedSrc,
      title,
      subtitle,
      mediaType: inferredMediaType,
      channelId,
      guideId,
      programId,
      sourceId,
      assetId,
      archivePath: rawReference,
      progressSeconds: recentlyPlayedRef.current.find((item) => item.id === id)?.progressSeconds ?? 0,
      updatedAt: Date.now(),
    };

    setRecentlyPlayed((items) => [nextRecentlyPlayed, ...items.filter((item) => item.id !== id)].slice(0, RECENTLY_PLAYED_LIMIT));
    setHistory((h) => recordPlay(h, id, nextRecentlyPlayed, Date.now(), nextRecentlyPlayed.progressSeconds));

    // startAtSeconds is a one-shot instruction for this play only: it is not stored in recently played.
    setNowPlaying({ ...nextRecentlyPlayed, ...(bufferMetadata ? { bufferMetadata } : {}), ...(typeof startAtSeconds === 'number' && Number.isFinite(startAtSeconds) && startAtSeconds > 0 ? { startAtSeconds } : {}) });
    // Auto-advance (next clip/program) keeps the viewer where they are.
    if (stayOnPageRef.current) { stayOnPageRef.current = false; return; }
    setDestination('player');
    if (typeof window !== 'undefined') window.location.hash = '#player';
  }, []);

  const handleAdvanceProgram = useCallback<PlayProgramCallback>((...args) => {
    stayOnPageRef.current = true;
    handlePlayProgram(...args);
  }, [handlePlayProgram]);

  const pauseExistingPlayerForCube = useCallback(() => {
    document.querySelector<HTMLMediaElement>('#persistent-player audio, #persistent-player video')?.pause();
  }, []);
  const startCubeArticlePlayback = useCallback((article: CubeArticle) => {
    const media = article.mediaReference;
    if (!media) return;
    // News Cube media, if introduced later, still enters the single App/player route.
    handlePlayProgram(media.src, article.title, article.publisherName, 'video');
  }, [handlePlayProgram]);

  const handleEpgSelect: PlayProgramCallback = useCallback((
    archivePath, title, subtitle, mediaType, channelId, guideId, programId, sourceId, assetId, startAtSeconds, bufferMetadata
  ) => {
    handlePlayProgram(archivePath, title, subtitle || 'Live EPG Schedule', mediaType, channelId, guideId, programId, sourceId, assetId, startAtSeconds, bufferMetadata);
  }, [handlePlayProgram]);

  // Main Guide View tunes in place: the one app player shows in its miniplayer and the viewer stays on the guide.
  const handleMainGuideSelect: PlayProgramCallback = useCallback((
    archivePath, title, subtitle, mediaType, channelId, guideId, programId, sourceId, assetId, startAtSeconds, bufferMetadata
  ) => {
    handleAdvanceProgram(archivePath, title, subtitle || 'Live EPG Schedule', mediaType, channelId, guideId, programId, sourceId, assetId, startAtSeconds, bufferMetadata);
  }, [handleAdvanceProgram]);

  const updateRecentlyPlayedProgress = useCallback((itemId: string, positionSeconds: number, durationSeconds?: number) => {
    if (!Number.isFinite(positionSeconds) || positionSeconds < 0) return;
    setRecentlyPlayed((items) => items.map((item) => item.id === itemId ? { ...item, progressSeconds: positionSeconds, updatedAt: Date.now() } : item));
    setHistory((h) => updateHistoryProgress(h, itemId, positionSeconds));
    if (!nowPlaying || mediaIdentity(nowPlaying) !== itemId) return;
    setWatchLaterEntries((items) => {
      const saved = isInWatchLater(items, itemId);
      const action = progressAction(positionSeconds, durationSeconds ?? 0, saved);
      if (action === 'remove') return removeWatchLater(items, itemId);
      if (action !== 'add' && action !== 'update') return items;
      const existing = items.find((item) => item.id === itemId);
      if (existing && Math.floor(existing.progressSeconds) === Math.floor(positionSeconds)
        && existing.durationSeconds === durationSeconds) return items;
      return addWatchLater(items, itemId, nowPlaying, Date.now(), {
        reason: 'auto-half',
        progressSeconds: positionSeconds,
        durationSeconds,
      }).list;
    });
  }, [nowPlaying]);

  const resumeRecentlyPlayed = useCallback((item: RecentlyPlayedItem) => {
    setNowPlaying(item);
    setRecentlyPlayed((items) => [item, ...items.filter((candidate) => candidate.id !== item.id)].slice(0, RECENTLY_PLAYED_LIMIT));
    setHistory((h) => recordPlay(h, item.id, item, Date.now(), item.progressSeconds));
    setDestination('player');
    if (typeof window !== 'undefined') window.location.hash = '#player';
  }, []);

  /** Replay a History / Favorites row: same item, resuming where it left off (live items start live). */
  const playSaved = useCallback((entry: NowPlayingMedia & { id: string; progressSeconds?: number }) => {
    const { id, progressSeconds, ...media } = entry as any;
    const at = typeof progressSeconds === 'number' && progressSeconds >= 5 && !isLiveRadioItem(media) ? progressSeconds : undefined;
    const item: RecentlyPlayedItem = { ...media, id, progressSeconds: progressSeconds ?? 0, updatedAt: Date.now() };
    delete (item as any).savedAt; delete (item as any).playedAt; delete (item as any).plays;
    setNowPlaying({ ...item, ...(at ? { startAtSeconds: at } : {}) });
    setRecentlyPlayed((items) => [item, ...items.filter((c) => c.id !== id)].slice(0, RECENTLY_PLAYED_LIMIT));
    setHistory((h) => recordPlay(h, id, item, Date.now(), item.progressSeconds));
    setDestination('player');
    if (typeof window !== 'undefined') window.location.hash = '#player';
  }, []);
  const nowPlayingId = nowPlaying ? mediaIdentity(nowPlaying) : null;
  const toggleNowPlayingWatchLater = useCallback(() => {
    if (!nowPlaying || !nowPlayingId) return;
    if (isInWatchLater(watchLaterEntries, nowPlayingId)) {
      setWatchLaterEntries(removeWatchLater(watchLaterEntries, nowPlayingId));
      return;
    }
    const progressSeconds = recentlyPlayedRef.current.find((item) => item.id === nowPlayingId)?.progressSeconds ?? 0;
    const added = addWatchLater(watchLaterEntries, nowPlayingId, nowPlaying, Date.now(), {
      reason: 'manual',
      progressSeconds,
    });
    setWatchLaterEntries(added.list);
  }, [nowPlaying, nowPlayingId, watchLaterEntries]);
  const radioFavs = useRadioFavorites();
  const radioStationId = nowPlaying?.channelId && nowPlaying.channelId.startsWith('radio:') ? nowPlaying.channelId : null;
  const nowPlayingIsFavorite = radioStationId ? radioFavs.has(radioStationId) : (nowPlayingId ? isMediaFavorite(favorites, nowPlayingId) : false);
  const toggleNowPlayingFavorite = useCallback(() => {
    if (!nowPlaying) return;
    // Radio stations live in the one radio favorites list (same as the Radio directory hearts).
    if (nowPlaying.channelId && nowPlaying.channelId.startsWith('radio:')) { toggleRadioFavorite(nowPlaying.channelId); return; }
    const id = mediaIdentity(nowPlaying);
    setFavorites((list) => { const r = toggleFavorite(list, id, nowPlaying, Date.now()); if (!r.added && isMediaFavorite(list, id)) sync.noteFavoriteRemoved(id); return r.list; });
  }, [nowPlaying, sync]);

  useAvSyncRecorder(nowPlaying);

  // The Player page fits one screen: it needs the real height of the top bar (+ mobile bottom bar) to size the video.
  useEffect(() => {
    const root = document.documentElement;
    const measure = () => {
      const top = document.querySelector('header')?.getBoundingClientRect().height ?? 0;
      const bottomEl = document.getElementById('mobile-bottom-nav');
      const bottom = bottomEl && getComputedStyle(bottomEl).display !== 'none' ? bottomEl.getBoundingClientRect().height : 0;
      root.style.setProperty('--ajn-nav-h', `${Math.round(top + bottom)}px`);
      root.style.setProperty('--ajn-bottom-h', `${Math.round(bottom)}px`);
    };
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    const header = document.querySelector('header');
    const bottomNav = document.getElementById('mobile-bottom-nav');
    if (ro && header) ro.observe(header);
    if (ro && bottomNav) ro.observe(bottomNav);
    window.addEventListener('resize', measure);
    return () => { ro?.disconnect(); window.removeEventListener('resize', measure); };
  }, [destination]);

  return (
    <AjnAppearanceProvider>
    <ToastProvider>
    <div className="min-h-screen bg-neutral-950 text-neutral-100 flex flex-col selection:bg-sky-500/30 selection:text-sky-200">
      <Navigation radioOpen={radioTopOpen} onToggleRadio={() => setRadioTopOpen((v) => !v)} currentDestination={destination} onNavigate={navigateTo} onOpenStartGuide={openStartGuide} onOpenInfo={openInfo} nowPlaying={nowPlaying} onPlayProgram={handlePlayProgram} suggestions={suggestCandidates} onSearch={(q) => { recordSearch(q); setExternalSearch((prev) => ({ q, n: prev.n + 1 })); navigateTo('search'); }} />
      <main id="canonical-main-viewport" className={`flex-1 w-full ${(destination === 'on-air' || destination === 'music-wall' || destination === 'hearings' || destination === 'classic-tv' || destination === 'retro-tv' || destination === 'british-tv' || destination === 'canadian-tv' || destination === 'tucker-tv' || destination === 'main-guide' || destination === 'tv-guide') ? 'max-w-none' : 'max-w-7xl'} mx-auto ${destination === 'on-air' ? 'px-2 pt-2' : (destination === 'music-wall' || destination === 'hearings' || destination === 'classic-tv' || destination === 'retro-tv' || destination === 'british-tv' || destination === 'canadian-tv' || destination === 'tucker-tv' || destination === 'main-guide' || destination === 'tv-guide') ? 'px-2 sm:px-3 pt-3' : 'px-3 sm:px-6 lg:px-8 pt-4 sm:pt-8'} ${destination === 'player' ? 'ajn-player-main' : (['radio','home','shows','today','library','search','news','news-cube','weather','on-air','desk','music-wall','hearings','classic-tv','retro-tv','british-tv','main-guide','history','watch-later','tv-guide'].includes(destination)) ? `ajn-screen-main${nowPlaying ? ' ajn-has-dock' : ''}` : nowPlaying ? 'pb-[18rem] md:pb-[12rem]' : 'pb-44 md:pb-32'}`}>
        {destination === 'home' && (
          <div key="view-home" className="view-fade-in w-full ajn-scroll-region" data-testid="scroll-region">
            <HomeView
              onNavigate={navigateTo}
              onPlayProgram={handlePlayProgram}
              nowPlaying={nowPlaying}
              recentlyPlayed={recentlyPlayed}
              onResumeRecentlyPlayed={resumeRecentlyPlayed}
              onClearRecentlyPlayed={() => setRecentlyPlayed([])}
              favorites={favorites}
              onPlayFavorite={playSaved}
            />
          </div>
        )}
        {hasVisitedTvGuide && (
          <div key="view-tv-guide" hidden={destination !== 'tv-guide'} data-ajn-scroll="tv-guide" data-testid="scroll-region" className="ajn-scroll-region view-fade-in w-full">
            <TvGuideView onSelectProgram={handleEpgSelect} onNavigate={navigateTo} active={destination === 'tv-guide'} playingChannelId={nowPlaying?.channelId ?? null} />
          </div>
        )}
        {/* The player stays mounted while you browse other pages, so audio keeps
            playing in the background; the mini dock is its on-page control. */}
        {nowPlaying ? (
          <div
            id="persistent-player"
            hidden={destination !== 'player' && destination !== 'main-guide'}
            // On Main Guide View this same element is re-styled by mainGuide.css as the miniplayer (no remount, no second video).
            style={destination === 'main-guide' ? { position: 'fixed', left: -10000, top: 0, width: 320, height: 180, overflow: 'hidden' } : undefined}
            className={`w-full ${destination === 'player' ? 'view-fade-in h-full' : ''}`}
          >
            <PlayerView nowPlaying={nowPlaying} onSelectProgram={handleAdvanceProgram} onNavigate={navigateTo} recentlyPlayed={recentlyPlayed} onResumeRecentlyPlayed={resumeRecentlyPlayed} onProgress={updateRecentlyPlayedProgress} isFavorite={nowPlayingIsFavorite} onToggleFavorite={toggleNowPlayingFavorite} isWatchLater={nowPlayingId ? isInWatchLater(watchLaterEntries, nowPlayingId) : false} onToggleWatchLater={toggleNowPlayingWatchLater} />
          </div>
        ) : destination === 'player' && (
          <div key="view-player" className="view-fade-in w-full">
            <PlayerView nowPlaying={nowPlaying} onSelectProgram={handleAdvanceProgram} onNavigate={navigateTo} recentlyPlayed={recentlyPlayed} onResumeRecentlyPlayed={resumeRecentlyPlayed} onProgress={updateRecentlyPlayedProgress} isFavorite={nowPlayingIsFavorite} onToggleFavorite={toggleNowPlayingFavorite} isWatchLater={nowPlayingId ? isInWatchLater(watchLaterEntries, nowPlayingId) : false} onToggleWatchLater={toggleNowPlayingWatchLater} />
          </div>
        )}
        {destination === 'shows' && (
          <div key="view-shows" data-testid="scroll-region" className="ajn-scroll-region view-fade-in w-full">
            <ShowDrawersView onSelectProgram={handleEpgSelect} />
          </div>
        )}
        {destination === 'today' && (
          <div key="view-today" data-testid="scroll-region" className="ajn-scroll-region view-fade-in w-full">
            <TodayView onSelectProgram={handleEpgSelect} onNavigate={navigateTo} />
          </div>
        )}
        {destination === 'library' && (
          <div key="view-library" data-testid="scroll-region" className="ajn-scroll-region view-fade-in w-full">
            <LibraryView onPlayProgram={handlePlayProgram} />
          </div>
        )}
        {destination === 'search' && (
          <div key="view-search" data-testid="scroll-region" className="ajn-scroll-region view-fade-in w-full">
            <SearchView
              onPlayProgram={handlePlayProgram}
              externalQuery={externalSearch}
              suggestions={suggestCandidates}
              onRecordSearch={recordSearch}
              onClearRecentSearches={() => setRecentSearches([])}
            />
          </div>
        )}
        {destination === 'news' && (
          <div key="view-news" data-testid="scroll-region" className="ajn-scroll-region view-fade-in w-full">
            <RumbleNewsWall />
          </div>
        )}
        {destination === 'news-cube' && (
          <div key="view-news-cube" data-testid="scroll-region" className="ajn-scroll-region view-fade-in w-full">
            <ErrorBoundary label="News Cube"><Suspense fallback={<p role="status" className="text-sm text-neutral-400">Loading News Cube…</p>}>
              <NewsCubePage
                startExistingPlayback={startCubeArticlePlayback}
                stopExistingPlayback={pauseExistingPlayerForCube}
              />
            </Suspense></ErrorBoundary>
          </div>
        )}
        {destination === 'radio' && (
          <div key="view-radio" className="view-fade-in w-full ajn-scroll-region" data-testid="scroll-region">
            <RadioView onPlayProgram={handleAdvanceProgram} nowPlaying={nowPlaying} recentlyPlayed={recentlyPlayed} onNavigate={navigateTo} />
          </div>
        )}
        {destination === 'history' && (
          <div key="view-history" data-testid="scroll-region" className="ajn-scroll-region view-fade-in w-full">
            <HistoryView
              entries={history}
              onPlay={playSaved}
              onRemove={(id) => { sync.noteHistoryRemoved(id); setHistory((h) => removeHistoryEntry(h, id)); }}
              onClear={() => { sync.noteHistoryCleared(); setHistory([]); }}
              sync={sync}
              isFavorite={(id) => isMediaFavorite(favorites, id)}
            />
          </div>
        )}
        {destination === 'watch-later' && (
          <div key="view-watch-later" data-testid="scroll-region" className="ajn-scroll-region view-fade-in w-full">
            <WatchLaterView
              entries={watchLaterEntries}
              onPlay={playSaved}
              onRemove={(id) => setWatchLaterEntries((items) => removeWatchLater(items, id))}
              onClear={() => setWatchLaterEntries([])}
              onMove={(fromId, toId) => setWatchLaterEntries((items) => moveWatchLater(items, fromId, toId))}
              onNudge={(id, dir) => setWatchLaterEntries((items) => nudgeWatchLater(items, id, dir))}
              onNavigate={navigateTo}
            />
          </div>
        )}
        {destination === 'weather' && (
          <div key="view-weather" data-testid="scroll-region" className="ajn-scroll-region view-fade-in w-full">
            <ErrorBoundary label="Weather"><Suspense fallback={<p role="status" className="text-sm text-neutral-400">Loading Weather…</p>}><WeatherView /></Suspense></ErrorBoundary>
          </div>
        )}
        {destination === 'on-air' && (
          // On Air plays only while it is the open page: leaving it unmounts it, and its cleanup stops both decks and the AudioContext.
          <div key="view-on-air" data-testid="scroll-region" className="ajn-scroll-region view-fade-in w-full">
            <ErrorBoundary label="On Air"><Suspense fallback={<p role="status" className="text-sm text-neutral-400">Loading On Air…</p>}>
              <OnAirPage stopExistingPlayback={pauseExistingPlayerForCube} />
            </Suspense></ErrorBoundary>
          </div>
        )}
        {isWallStation(destination) && (
          <div key="view-walls" data-testid="scroll-region" className="ajn-scroll-region view-fade-in w-full">
            <WallsPage station={destination as WallStationId} onStation={navigateTo} stopExistingPlayback={pauseExistingPlayerForCube} />
          </div>
        )}
        {destination === 'main-guide' && (
          <div key="view-main-guide" data-testid="scroll-region" className="ajn-scroll-region view-fade-in w-full">
            <ErrorBoundary label="Main Guide View"><Suspense fallback={<p role="status" className="text-sm text-neutral-400">Loading Main Guide View…</p>}><MainGuidePage onSelectProgram={handleMainGuideSelect} onNavigate={navigateTo} nowPlaying={nowPlaying} active={destination === 'main-guide'} /></Suspense></ErrorBoundary>
          </div>
        )}
        {destination === 'desk' && (
          <div key="view-desk" data-testid="scroll-region" className="ajn-scroll-region view-fade-in w-full">
            <ErrorBoundary label="Declassified Desk"><Suspense fallback={<p role="status" className="text-sm text-neutral-400">Loading Declassified Desk…</p>}><DeskView /></Suspense></ErrorBoundary>
          </div>
        )}
        {destination === 'dev' && (
          <div key="view-dev" className="view-fade-in w-full">
            <DevModeView onNavigate={navigateTo} />
          </div>
        )}
      </main>
      <RadioDock nowPlaying={nowPlaying} onPlay={handleAdvanceProgram} onNavigate={navigateTo} miniPlayerShowing={destination !== 'player'} hideFloatingButton={destination === 'on-air'} />
      <StartGuide open={startGuideOpen} onClose={closeStartGuide} onNavigate={navigateTo} />
      <InfoModal open={infoOpen} onClose={closeInfo} />
      <MainGuideReturn destination={destination} onNavigate={navigateTo} />
      <SyncedVideoPip nowPlaying={nowPlaying} onPlay={handleAdvanceProgram} onNavigate={navigateTo} />
      {/* Radio dropdown (top bar). Always mounted so audio never stops; hidden until the Radio button next to Home is pressed. */}
      <div data-testid="radio-top-dropdown" className={radioTopOpen ? 'block' : 'hidden'}>
        {!nowPlaying && <IdleDock onPlayProgram={handleAdvanceProgram} />}
        {nowPlaying && (
          <MiniPlayerDock nowPlaying={nowPlaying} onOpenFullPlayer={() => { setRadioTopOpen(false); navigateTo('player'); }} onDismiss={() => setNowPlaying(null)} onPlayProgram={handleAdvanceProgram} onNavigate={navigateTo} />
        )}
      </div>
    </div>
    </ToastProvider>
    </AjnAppearanceProvider>
  );
}
