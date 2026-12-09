import { bufferGaugeMetadata } from "../utils/bufferGauge";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import JimboMovieNotesPanel from '../movies/JimboMovieNotesPanel';
import { PlayCircle, Heart, Bookmark } from "lucide-react";
import { RUSH_PRELUDE_PROGRAM, RUSH_PROGRAM, resolveRushNext, rushProgramDate, upNextLabel, type RushNext } from "../utils/rushNext";
import { loadRushSettings, markRushPreludeSeenToday, RUSH_SETTINGS_EVENT } from "../utils/rushSettings";
import MinimalPlayer from "../MinimalPlayer";
import { BrowsePanel } from "./BrowsePanel";
import { PlayerDock } from "./PlayerDock";
import { PlayerWidgets, type WidgetSpec } from "./PlayerWidget";
import { toPlayableSrc } from "../utils/playableSrc";
import { reportTelemetry } from "../telemetry";
import { AvSyncControls } from "./AvSyncControls";
import { FullShowStatus } from "./FullShowStatus";
import { getShowQueue, isQueuePart, peekNextPart, stepShowQueue, syncShowQueue } from "../utils/showQueue";
import { GUIDE_FALLBACK_ORDER, fullShowTargets, nextInLoop, pickAnotherItem, radioNext, targetKey, type PlayTarget } from "../utils/continuity";
import { loadAjnFeeds } from "../services/ajnFeeds";
import { getAjnFeedsState, reloadAjnFeeds } from '../hooks/useAjnFeeds';
import { buildRadioCatalog } from "../utils/ajnRadioCatalog";
import { pickLatestFullShows, type FeedItemLike } from "../utils/latestFullShows";
import { CaptionPanel } from "../news/captions/CaptionPanel";
import { useCaptionTrack } from "../news/captions/useCaptionTrack";
import type { ProxyErrorBody } from "../utils/archiveFailure";
import { MAX_CONSECUTIVE_PLAYBACK_FAILURES, shouldHoldForArchiveOutage, shouldStopAfterConsecutiveFailures } from "../utils/playbackFailurePolicy";
import { archiveIdentifierFromPath } from "../utils/thumbnail";
import { archiveRetryWaitMs, classifyArchiveFailure } from "../utils/archiveFailure";
import { SubtitleToggle } from "./SubtitleToggle";
import { useArchiveStatus } from "../hooks/useArchiveStatus";
import { getLastArchiveProgressAt, getLastArchiveProgressPosition } from "../utils/archivePlaybackEvidence";
import { retryStartAtSeconds, scheduleArchiveOutageRetry } from "../utils/archiveOutageRetry";
import { RadioCaptionPanel } from "../news/captions/RadioCaptionPanel";
import { useStationTheme } from "../utils/stationArt";
import { StationBanner } from "./StationBanner";
import { isArchiveMusicPlayback } from "../utils/isArchiveMusicPlayback";
import { deckQueueFor, ensureDeckQueue } from "../utils/deckQueue";
import type { Program, RecentlyPlayedItem } from "../types";
import "./playerWide.css";

/** Readable, stable id for a show title: "<channelId>/<title-slug>". Used in logs
 *  and telemetry so a failing playback can be found by name. */
/** Which item follows `np` in `programs`: the next clip of a segmented show, else the next program
 *  (wrapping to the first). One rule shared by auto-advance and the next-track preload. */
export type NextPick =
  | { kind: "segment"; cur: any; seg: any }
  | { kind: "program"; next: any; nextIndex: number };
export function pickNext(np: { programId?: string; assetId?: string; archivePath?: string; src?: string }, programs: any[]): NextPick | null {
  if (!programs.length) return null;
  const currentIndex = programs.findIndex((p: any) =>
    (np.programId && p.id === np.programId) ||
    (np.assetId && (p.assetId ?? p.metadata?.assetId) === np.assetId) ||
    (np.archivePath && p.archivePath === np.archivePath) ||
    p.mediaUrl === np.src,
  );
  const cur = currentIndex >= 0 ? programs[currentIndex] : null;
  const segs: any[] = Array.isArray(cur?.metadata?.segments) ? cur.metadata.segments : [];
  if (segs.length > 1) {
    const si = segs.findIndex((s) => (np.archivePath && s.archivePath === np.archivePath) || s.mediaUrl === np.src || s.archivePath === np.src);
    const seg = si >= 0 ? segs[si + 1] : null;
    if (seg) return { kind: "segment", cur, seg };
  }
  const nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % programs.length;
  const next = programs[nextIndex];
  return next ? { kind: "program", next, nextIndex } : null;
}

export function titleIdOf(channelId: string | undefined, title: string | undefined): string {
  const slug = String(title ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  return `${channelId || "none"}/${slug || "untitled"}`;
}

// Playlists often contain a few items Archive has restricted or removed; skip
// past them quickly, but give up after a long run so a dead channel stops.
const SKIP_AFTER_ERROR_MS = 1500;
// After a long run of failures (offline?) keep trying, but slowly: playback is never left idle.
const SLOW_RETRY_MS = 30_000;
const CAPTION_OVERLAY_PREF_KEY = "ajn.captionOverlay.v1";

function readCaptionOverlayPreference(): boolean {
  try { return window.localStorage.getItem(CAPTION_OVERLAY_PREF_KEY) === "on"; }
  catch { return false; }
}

function writeCaptionOverlayPreference(enabled: boolean): void {
  try { window.localStorage.setItem(CAPTION_OVERLAY_PREF_KEY, enabled ? "on" : "off"); }
  catch { /* Browser storage can be disabled; the in-memory preference still works. */ }
}

export function PlayerView({ nowPlaying, onSelectProgram, onProgress, onNavigate, isFavorite = false, onToggleFavorite, isWatchLater = false, onToggleWatchLater, recentlyPlayed = [], onResumeRecentlyPlayed }: any) {
  const failuresRef = useRef(0);
  const failureContextRef = useRef<ProxyErrorBody | null>(null);
  const stoppedInstanceRef = useRef<unknown>(null);
  const playerWrapRef = useRef<HTMLDivElement | null>(null);
  const seenPreludeProgramsRef = useRef<Set<string>>(new Set());
  const [retryNonce, setRetryNonce] = useState(0);
  const [retryPosition, setRetryPosition] = useState<{ key: string; seconds: number } | null>(null);
  const [playbackStopped, setPlaybackStopped] = useState(false);
  const [archivePausedForOutage, setArchivePausedForOutage] = useState(false);
  const skipTimerRef = useRef<number | null>(null);
  const getPlayerVideo = useCallback(() => playerWrapRef.current?.querySelector("video") ?? null, []);
  /** When the last failure was our circuit pause on a storage host, Retry before this time cannot succeed. */
  const retryNotBeforeRef = useRef(0);
  const retryWaitTimerRef = useRef<number | null>(null);
  const [retryWaitUntil, setRetryWaitUntil] = useState<number | null>(null);
  const [retryClock, setRetryClock] = useState(() => Date.now());
  const { state: archiveState, refresh: refreshArchiveStatus } = useArchiveStatus();
  const archiveMusicOn = isArchiveMusicPlayback(nowPlaying?.mediaType, nowPlaying?.channelId);
  const captionState = useCaptionTrack(
    nowPlaying?.guideId !== "cable-tv" || nowPlaying.mediaType === "audio" || archiveMusicOn ? undefined : nowPlaying.archivePath,
    getPlayerVideo,
  );
  const [captionOverlayOn, setCaptionOverlayOn] = useState(readCaptionOverlayPreference);
  const [nativeSubtitlesShowing, setNativeSubtitlesShowing] = useState(false);
  const reportNativeSubtitleMode = useCallback((showing: boolean) => setNativeSubtitlesShowing(showing), []);
  const archiveMusicRecentlyPlayed = useMemo(() => {
    if (!archiveMusicOn) return [];
    const current = nowPlaying;
    return (Array.isArray(recentlyPlayed) ? recentlyPlayed as RecentlyPlayedItem[] : [])
      .filter((item) => isArchiveMusicPlayback(item.mediaType, item.channelId))
      .filter((item) =>
        item.programId !== current?.programId &&
        item.archivePath !== current?.archivePath &&
        item.src !== current?.src,
      )
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 6);
  }, [archiveMusicOn, recentlyPlayed, nowPlaying]);
  const [archiveMusicUpcoming, setArchiveMusicUpcoming] = useState<Program[]>([]);

  // 24/7 continuity: when a program ends (or fails), play the next program on the
  // same channel, wrapping to the first one. If the current program can't be
  // found in the refreshed schedule, start the channel from its first program.
  // Each play is a new nowPlaying object: that object is the playback instance.
  // Async advance work checks it is still current before acting, so Stop, a
  // manual pick, or a replay made meanwhile always wins over a late result.
  const latestRef = useRef(nowPlaying);
  latestRef.current = nowPlaying;
  const advancingForRef = useRef<unknown>(null);

  // Rush: work out what plays next once per play (and again if the preference
  // changes). The auto-advance and the Up Next line both read this one result.
  const [continueAcross, setContinueAcross] = useState(() => loadRushSettings().continueAcrossDates);
  useEffect(() => {
    const on = (e: Event) => setContinueAcross(Boolean((e as CustomEvent).detail?.continueAcrossDates));
    window.addEventListener(RUSH_SETTINGS_EVENT, on);
    return () => window.removeEventListener(RUSH_SETTINGS_EVENT, on);
  }, []);
  const rushPlanRef = useRef<{ instance: unknown; continueAcross: boolean; promise: Promise<RushNext>; ms?: number } | null>(null);
  const [upNext, setUpNext] = useState<RushNext | null>(null);
  const rushPlanFor = useCallback((instance: any): Promise<RushNext> => {
    const cur = rushPlanRef.current;
    if (cur && cur.instance === instance && cur.continueAcross === continueAcross) return cur.promise;
    const t0 = performance.now();
    const entry: { instance: unknown; continueAcross: boolean; promise: Promise<RushNext>; ms?: number } = { instance, continueAcross, promise: null as any };
    entry.promise = resolveRushNext(String(instance.programId), continueAcross, fetch, () => latestRef.current !== instance)
      .then((n) => { entry.ms = Math.round(performance.now() - t0); return n; });
    rushPlanRef.current = entry;
    return entry.promise;
  }, [continueAcross]);
  useEffect(() => {
    setUpNext(null);
    if (!nowPlaying || nowPlaying.channelId !== "rush-vod" || !rushProgramDate(String(nowPlaying.programId ?? ""))) return;
    let live = true;
    void rushPlanFor(nowPlaying).then((n) => { if (live) setUpNext(n); });
    return () => { live = false; };
  }, [nowPlaying, rushPlanFor]);

  useEffect(() => {
    const programId = String(nowPlaying?.programId ?? "");
    if (nowPlaying?.channelId !== "rush-vod" || !RUSH_PRELUDE_PROGRAM.test(programId)) return;
    const video = playerWrapRef.current?.querySelector("video");
    if (!video) return;
    const markSeen = () => {
      if (seenPreludeProgramsRef.current.has(programId)) return;
      seenPreludeProgramsRef.current.add(programId);
      markRushPreludeSeenToday();
    };
    video.addEventListener("playing", markSeen, { once: true });
    return () => video.removeEventListener("playing", markSeen);
  }, [nowPlaying?.channelId, nowPlaying?.programId, nowPlaying?.src]);

  // The channel's program list, fetched once per playing item and shared by the next-track preload
  // and the end-of-track advance (the schedule payload is large; never fetch it twice per item).
  const scheduleRef = useRef<{ instance: unknown; promise: Promise<any[]> } | null>(null);
  const schedulePrograms = useCallback((instance: any): Promise<any[]> => {
    const cur = scheduleRef.current;
    if (cur && cur.instance === instance) return cur.promise;
    const guideId = instance.guideId || "cable-tv";
    const fromDeck = deckQueueFor(instance.programId);                 // a song played from a Music deck pool: the deck's own upcoming order
    if (fromDeck) { const ready = Promise.resolve<any[]>(fromDeck); scheduleRef.current = { instance, promise: ready }; return ready; }
    const promise = (async () => {
      const poolQueue = await ensureDeckQueue(instance.programId, instance.channelId).catch(() => null);   // a pool song the deck did not publish: build its order from the pool
      if (poolQueue) return poolQueue as any[];
      // Ask for this channel only: the whole guide can be tens of MB and must never be what stops the next item from playing.
      const chan = instance.channelId ? `&channel=${encodeURIComponent(instance.channelId)}` : "";
      const res = await fetch(`/api/schedule?guide=${encodeURIComponent(guideId)}${chan}`);
      if (!res.ok) throw new Error(`schedule HTTP ${res.status}`);
      const data = await res.json();
      const channels = Array.isArray(data.channels) ? data.channels : [];
      const channel = channels.find((c: any) => c.id === instance.channelId);
      const programs: any[] = Array.isArray(channel?.programs) ? channel.programs : [];
      // A podcast picked by hand may not be on air today: then its neighbours come from the show's full episode list.
      const onAir = programs.some((p) => p.id === instance.programId || p.mediaUrl === instance.src);
      return !onAir && Array.isArray(channel?.episodes) ? channel.episodes : programs;
    })();
    // A failed lookup is not cached: the advance retries it.
    promise.catch(() => { if (scheduleRef.current?.promise === promise) scheduleRef.current = null; });
    scheduleRef.current = { instance, promise };
    return promise;
  }, []);
  // The dock's Next/Prev read the published deck order: make sure one exists whenever a pool song plays.
  useEffect(() => {
    if (!nowPlaying) return;
    void ensureDeckQueue(nowPlaying.programId, nowPlaying.channelId).catch(() => null);
  }, [nowPlaying]);
  useEffect(() => {
    if (!archiveMusicOn || !nowPlaying) {
      setArchiveMusicUpcoming((current) => current.length ? [] : current);
      return;
    }
    setArchiveMusicUpcoming([]);
    let live = true;
    void schedulePrograms(nowPlaying).then((programs: Program[]) => {
      if (!live || latestRef.current !== nowPlaying) return;
      const pick = pickNext(nowPlaying, programs);
      if (!pick) {
        setArchiveMusicUpcoming([]);
        return;
      }
      if (pick.kind === "segment") {
        setArchiveMusicUpcoming([pick.seg as Program]);
        return;
      }
      const count = Math.min(6, programs.length);
      setArchiveMusicUpcoming(Array.from({ length: count }, (_, offset) => programs[(pick.nextIndex + offset) % programs.length]));
    }).catch(() => {
      if (live) setArchiveMusicUpcoming([]);
    });
    return () => { live = false; };
  }, [archiveMusicOn, nowPlaying, schedulePrograms]);

  // Browse panel "Up Next": the next programs on this channel (same schedule lookup the advance uses; cached per playing item).
  const [browseUpcoming, setBrowseUpcoming] = useState<Program[]>([]);
  useEffect(() => {
    if (!nowPlaying || !nowPlaying.channelId || nowPlaying.channelId === "rush-vod" || isQueuePart(nowPlaying.programId)) {
      setBrowseUpcoming((current) => current.length ? [] : current);
      return;
    }
    let live = true;
    void schedulePrograms(nowPlaying).then((programs: Program[]) => {
      if (!live || latestRef.current !== nowPlaying) return;
      const pick = pickNext(nowPlaying, programs);
      if (!pick || !programs.length) { setBrowseUpcoming([]); return; }
      if (pick.kind === "segment") { setBrowseUpcoming([pick.seg as Program]); return; }
      const count = Math.min(6, programs.length);
      setBrowseUpcoming(Array.from({ length: count }, (_, offset) => programs[(pick.nextIndex + offset) % programs.length]));
    }).catch(() => { if (live) setBrowseUpcoming([]); });
    return () => { live = false; };
  }, [nowPlaying, schedulePrograms]);
  const browseRecent = useMemo(() => {
    const current = nowPlaying;
    return (Array.isArray(recentlyPlayed) ? recentlyPlayed as RecentlyPlayedItem[] : [])
      .filter((item) => item.programId !== current?.programId && item.archivePath !== current?.archivePath && item.src !== current?.src)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 4);
  }, [recentlyPlayed, nowPlaying]);

  const resumeArchiveRecent = useCallback((item: RecentlyPlayedItem) => {
    if (onResumeRecentlyPlayed) {
      onResumeRecentlyPlayed(item);
      return;
    }
    onSelectProgram(item.archivePath || item.src, item.title, item.subtitle, item.mediaType, item.channelId, item.guideId, item.programId, item.sourceId, item.assetId, item.progressSeconds);
  }, [onResumeRecentlyPlayed, onSelectProgram]);

  const selectArchiveUpcoming = useCallback((program: Program) => {
    const ref = program.archivePath || program.mediaUrl;
    if (!ref) return;
    onSelectProgram(ref, program.title, program.description, program.mediaType, program.channelId, program.guideId, program.id,
      program.sourceId ?? program.metadata?.sourceId, program.assetId ?? program.metadata?.assetId);
  }, [onSelectProgram]);
  /** Previous program of the channel (wraps); Rush calendar items have no neighbour. */
  const goPrev = useCallback(async () => {
    const instance = latestRef.current;
    if (instance && isQueuePart(instance.programId)) {
      const q = getShowQueue()!; const prevPart = stepShowQueue(-1);
      if (prevPart) onSelectProgram(prevPart.src, prevPart.title, `Full show · ${q.label}`, prevPart.mediaType, "ajn-radio", "ajn-radio", prevPart.programId);
      return;
    }
    if (!instance || (instance.channelId === "rush-vod" &&
        (RUSH_PROGRAM.test(String(instance.programId ?? "")) || RUSH_PRELUDE_PROGRAM.test(String(instance.programId ?? ""))))) return;
    const programs = await schedulePrograms(instance).catch(() => [] as any[]);
    if (latestRef.current !== instance || !programs.length) return;
    const i = programs.findIndex((p: any) => (instance.programId && p.id === instance.programId) || (instance.archivePath && p.archivePath === instance.archivePath) || p.mediaUrl === instance.src);
    const prev = programs[i <= 0 ? programs.length - 1 : i - 1];
    if (!prev) return;
    onSelectProgram(prev.archivePath || prev.mediaUrl, prev.title, prev.description, prev.mediaType, prev.channelId, prev.guideId, prev.id,
      prev.sourceId ?? prev.metadata?.sourceId, prev.assetId ?? prev.metadata?.assetId);
  }, [onSelectProgram, schedulePrograms]);
  /** The playable URL + media type of what follows, or null (Rush, unknown, lookup failed). */
  const resolveNext = useCallback(async (): Promise<{ src: string; mediaType: string; programId?: string } | null> => {
    const instance = latestRef.current;
    if (instance && isQueuePart(instance.programId)) { const n = peekNextPart(); return n ? { src: toPlayableSrc(n.src), mediaType: n.mediaType } : null; }
    if (!instance || (instance.channelId === "rush-vod" &&
        (RUSH_PROGRAM.test(String(instance.programId ?? "")) || RUSH_PRELUDE_PROGRAM.test(String(instance.programId ?? ""))))) return null;
    try {
      const programs = await schedulePrograms(instance);
      if (latestRef.current !== instance) return null;
      const pick = pickNext(instance, programs);
      if (!pick) return null;
      const item = pick.kind === "segment" ? pick.seg : pick.next;
      const ref = String(item.archivePath || item.mediaUrl || "").trim();
      if (!ref) return null;
      return { src: toPlayableSrc(ref), mediaType: String((pick.kind === "segment" ? pick.cur : pick.next).mediaType ?? ""), programId: String((item as { id?: string }).id ?? "") || undefined };
    } catch { return null; }
  }, [schedulePrograms]);

  // Continuity bookkeeping. `failedRef` = items that failed since something last played (never picked again in this chain).
  const failedRef = useRef<Set<string>>(new Set());
  const fallbackLoopRef = useRef<PlayTarget[] | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  /** Set while the AJN Full Shows fallback is what is playing: its end loops the fallback instead of walking the Radio list. A manual pick clears it. */
  const fallbackKeyRef = useRef<string | null>(null);

  const playTarget = useCallback((instance: any, t: PlayTarget, event: string): true => {
    if (event === "playback.fallback_full_shows" || event === "playback.fallback_loop") fallbackKeyRef.current = targetKey(t);
    reportTelemetry({ event, guideId: t.guideId ?? null, channelId: t.channelId ?? null, programId: t.programId ?? null,
      titleId: titleIdOf(t.channelId, t.title), sourceId: t.sourceId ?? null, assetId: t.assetId ?? null, mediaPath: t.src });
    // A one-item loop replays the same file: remount the player so it restarts instead of staying ended.
    if (t.src === instance.src || t.src === instance.archivePath) setRetryNonce((n) => n + 1);
    onSelectProgram(t.src, t.title, t.description, t.mediaType, t.channelId, t.guideId, t.programId, t.sourceId, t.assetId);
    return true;
  }, [onSelectProgram]);

  /** Tier 2: another playable video/audio item from any guide (smallest guides first). Skips the current and failed items. */
  const findOtherItem = useCallback(async (instance: any, stale: () => boolean): Promise<PlayTarget | null> => {
    for (const guideId of GUIDE_FALLBACK_ORDER) {
      if (stale()) return null;
      try {
        const ctl = new AbortController(); const timer = window.setTimeout(() => ctl.abort(), 25_000);
        const res = await fetch(`/api/schedule?guide=${encodeURIComponent(guideId)}`, { signal: ctl.signal }).finally(() => window.clearTimeout(timer));
        if (!res.ok) continue;
        const data = await res.json();
        const t = pickAnotherItem([{ guideId, channels: Array.isArray(data.channels) ? data.channels : [] }], instance, failedRef.current, Date.now());
        if (t) return t;
      } catch { /* this guide is unavailable: try the next one */ }
    }
    return null;
  }, []);

  /** Tier 3: AJN Full Shows audio (newest whole show of each AJN show). Loaded once, then looped. */
  const loadFullShowsLoop = useCallback(async (): Promise<PlayTarget[]> => {
    if (fallbackLoopRef.current?.length) return fallbackLoopRef.current;
    let snap = getAjnFeedsState();
    if (!snap.data) { await reloadAjnFeeds(); snap = getAjnFeedsState(); }
    const byFeed: Record<string, FeedItemLike[]> = {};
    for (const id of ["Alex", "WarRoom"] as const) byFeed[id] = (snap.data?.items ?? []).filter((i) => i.feedId === id);
    const loop = fullShowTargets(pickLatestFullShows(byFeed));
    if (loop.length) fallbackLoopRef.current = loop;
    return loop;
  }, []);

  /** Tiers 2-4. Returns true when something was started (or the instance was superseded). */
  const continueElsewhere = useCallback(async (instance: any, stale: () => boolean): Promise<boolean> => {
    const failed = failedRef.current; const curKey = targetKey(instance);
    // Whatever the listener chose keeps playing until they choose something else: a music pool never wanders off to another item or the AJN Radio loop.
    if (isArchiveMusicPlayback(instance.mediaType, instance.channelId)) return false;
    // Already inside the Full Shows loop: stay in it (and wrap around).
    const loop0 = fallbackLoopRef.current;
    if (loop0?.some((t) => targetKey(t) === curKey)) {
      const t = nextInLoop(loop0, curKey, failed);
      if (t) return playTarget(instance, t, "playback.fallback_loop");
    }
    const other = await findOtherItem(instance, stale);
    if (stale()) return true;
    if (other) return playTarget(instance, other, "playback.continue_other");
    let loop: PlayTarget[] = [];
    try { loop = await loadFullShowsLoop(); } catch { /* handled below */ }
    if (stale()) return true;
    const t = nextInLoop(loop, curKey, failed);
    if (t) return playTarget(instance, t, "playback.fallback_full_shows");
    return false;
  }, [findOtherItem, loadFullShowsLoop, playTarget]);

  /** Tier 1: what follows in the current list. true = started or superseded; false = nothing follows (fall through to tiers 2-4). */
  const nextInList = useCallback(async (instance: any, reason: "ended" | "error", stale: () => boolean): Promise<boolean> => {
    // A Full Show plays its real parts in order (and reports a part that fails) before any channel-schedule logic.
    if (isQueuePart(instance.programId)) {
      const q = getShowQueue()!;
      const nextPart = stepShowQueue(1, reason === "error");
      if (nextPart) { onSelectProgram(nextPart.src, nextPart.title, `Full show · ${q.label}`, nextPart.mediaType, "ajn-radio", "ajn-radio", nextPart.programId); return true; }
      return false; // last part played: the rest of the chain decides
    }

    // AJN Radio items have no schedule: the next entry of the Radio list (wrapping).
    if (instance.channelId === "ajn-radio" || instance.channelId === "ajn-exclusive") {
      try {
        const { items } = await loadAjnFeeds(new AbortController().signal);
        const cat = buildRadioCatalog(items.filter((i) => i.url).map((i) => ({ id: i.id, title: i.title, url: i.url!, mediaType: i.mediaType as "audio" | "video", publishedAt: i.publishedAt })));
        const list = [...cat.radio, ...cat.exclusive];
        const t = radioNext(list, instance.programId, instance.mediaType === "video", failedRef.current);
        if (stale()) return true;
        if (t) return playTarget(instance, t, "playback.advance");
      } catch { /* feeds unavailable: fall through */ }
      return false;
    }

    // Rush picked from the calendar: the next hour, then (if the preference is on)
    // the next available date. Same computation as the Up Next line.
    if (instance.channelId === "rush-vod" &&
        (RUSH_PROGRAM.test(String(instance.programId ?? "")) || RUSH_PRELUDE_PROGRAM.test(String(instance.programId ?? "")))) {
      const n = await rushPlanFor(instance);
      if (stale()) return true;
      const base = { guideId: instance.guideId ?? null, channelId: "rush-vod", programId: instance.programId ?? null,
        titleId: titleIdOf("rush-vod", instance.title), sourceId: null, assetId: null };
      if (n.kind === "failed") {
        reportTelemetry({ ...base, event: "rush.auto_advance_failed", mediaPath: null, httpStatus: n.httpStatus ?? null,
          failureReason: n.failureReason, lookupDurationMs: n.lookupDurationMs });
        return false;
      }
      if (n.kind !== "next") { reportTelemetry({ ...base, event: `rush.auto_advance_${n.kind}`, mediaPath: null }); return false; }
      reportTelemetry({ ...base, event: n.item.date === rushProgramDate(String(instance.programId ?? "")) ? "rush.auto_advance" : "rush.auto_advance_next_date",
        mediaPath: n.item.archivePath, lookupDurationMs: rushPlanRef.current?.ms ?? null });
      onSelectProgram(n.item.archivePath, n.item.title, n.item.subtitle, "audio", "rush-vod", "audio-podcasts", n.item.programId);
      return true;
    }

    if (!instance.channelId) return false; // a single item with no list (e.g. opened from History): tiers 2-4
    const programs = await schedulePrograms(instance).catch(() => [] as any[]);
    if (stale()) return true;
    if (programs.length === 0) return false;

    const pick = pickNext(instance, programs);
    if (!pick) return false;
    if (pick.kind === "segment") {
      const { cur, seg } = pick;
      reportTelemetry({ event: "playback.segment", guideId: cur.guideId ?? null, channelId: cur.channelId ?? null,
        programId: cur.id ?? null, titleId: titleIdOf(cur.channelId, cur.title), sourceId: cur.sourceId ?? null, assetId: cur.assetId ?? null, mediaPath: seg.archivePath ?? seg.mediaUrl ?? null });
      onSelectProgram(seg.archivePath || seg.mediaUrl, cur.title, cur.description, cur.mediaType,
        cur.channelId, cur.guideId, cur.id, cur.sourceId ?? cur.metadata?.sourceId, cur.assetId ?? cur.metadata?.assetId, undefined, bufferGaugeMetadata(cur.metadata));
      return true;
    }
    const { next, nextIndex } = pick;
    const sourceId = next.sourceId ?? next.metadata?.sourceId;
    const assetId = next.assetId ?? next.metadata?.assetId;
    if (!(next.archivePath || next.mediaUrl)) return false;
    reportTelemetry({
      event: nextIndex === 0 ? "playback.loop" : "playback.advance",
      guideId: next.guideId ?? null,
      channelId: next.channelId ?? null,
      programId: next.id ?? null,
      titleId: titleIdOf(next.channelId, next.title),
      sourceId: sourceId ?? null,
      assetId: assetId ?? null,
      mediaPath: (next.archivePath || next.mediaUrl) ?? null,
    });
    onSelectProgram(next.archivePath || next.mediaUrl, next.title, next.description, next.mediaType,
      next.channelId, next.guideId, next.id, sourceId, assetId, undefined, bufferGaugeMetadata(next.metadata));
    return true;
  }, [onSelectProgram, playTarget, rushPlanFor, schedulePrograms]);

  /** Never idle: 1) next in the current list, 2) another item in the app, 3) AJN Full Shows audio, 4) loop; if even that
   *  cannot start (offline), retry slowly instead of stopping. One transition per playback instance. */
  const advance = useCallback(async (reason: "ended" | "error") => {
    const instance = nowPlaying;
    if (!instance || latestRef.current !== instance || advancingForRef.current === instance) return;
    advancingForRef.current = instance;
    const stale = () => latestRef.current !== instance;
    if (reason === "error") {
      failedRef.current.add(targetKey(instance));
      const mediaPath = instance.archivePath ?? instance.src ?? null;
      const proxyFailure = failureContextRef.current;
      reportTelemetry({
        event: "playback.skip_failed",
        guideId: instance.guideId ?? null,
        channelId: instance.channelId ?? null,
        programId: instance.programId ?? null,
        titleId: titleIdOf(instance.channelId, instance.title),
        sourceId: instance.sourceId ?? null,
        assetId: instance.assetId ?? null,
        archiveIdentifier: archiveIdentifierFromPath(mediaPath),
        mediaPath,
        proxyRequestId: proxyFailure?.proxyRequestId ?? null,
        httpStatus: proxyFailure?.upstreamStatus ?? null,
        reason: proxyFailure?.errorCode ?? null,
      });
      failureContextRef.current = null;
    }
    const inFallback = fallbackKeyRef.current !== null && fallbackKeyRef.current === targetKey(instance);
    if (!inFallback && await nextInList(instance, reason, stale).catch(() => false)) return;
    if (stale()) return;
    if (await continueElsewhere(instance, stale).catch(() => false)) return;
    if (stale()) return;
    reportTelemetry({ event: "playback.continuity_exhausted", guideId: instance.guideId ?? null, channelId: instance.channelId ?? null, programId: instance.programId ?? null,
      titleId: titleIdOf(instance.channelId, instance.title), sourceId: instance.sourceId ?? null, assetId: instance.assetId ?? null,
      archiveIdentifier: archiveIdentifierFromPath(instance.archivePath ?? instance.src), mediaPath: instance.archivePath ?? instance.src ?? null,
      proxyRequestId: failureContextRef.current?.proxyRequestId ?? null });
    // Visible, honest, and not final: try again shortly (cleared when something else starts playing).
    retryTimerRef.current = window.setTimeout(() => {
      if (latestRef.current !== instance) return;
      failedRef.current.clear(); advancingForRef.current = null; void advance(reason);
    }, SLOW_RETRY_MS);
  }, [nowPlaying, nextInList, continueElsewhere]);

  // A manual pick (anything other than what the fallback started) ends fallback mode.
  useEffect(() => { if (fallbackKeyRef.current && nowPlaying && targetKey(nowPlaying) !== fallbackKeyRef.current) fallbackKeyRef.current = null; }, [nowPlaying]);
  // Anything that is not a part of the active Full Show ends it; picking another part moves the position.
  useEffect(() => { syncShowQueue(nowPlaying?.programId); }, [nowPlaying?.programId]);
  useEffect(() => () => { if (skipTimerRef.current) window.clearTimeout(skipTimerRef.current); if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current); }, [nowPlaying]);

  const meta = useMemo(() => nowPlaying ? ({
    titleId: titleIdOf(nowPlaying.channelId, nowPlaying.title),
    guideId: nowPlaying.guideId ?? "unknown",
    channelId: nowPlaying.channelId ?? "unknown",
    programId: nowPlaying.programId ?? "unknown",
    sourceId: nowPlaying.sourceId ?? "unknown",
    assetId: nowPlaying.assetId ?? "unknown",
    path: nowPlaying.archivePath ?? nowPlaying.src,
  }) : null, [nowPlaying]);
  const retryPlayerMedia = useMemo(() => {
    if (!nowPlaying || !retryPosition || retryPosition.key !== targetKey(nowPlaying)) return nowPlaying;
    return { ...nowPlaying, startAtSeconds: retryPosition.seconds };
  }, [nowPlaying, retryPosition]);

  const stationTheme = useStationTheme(nowPlaying?.channelId, nowPlaying?.title); // live radio: logo + station colours (null for everything else)
  const onError = useCallback(async (err: MediaError | null, proxyFailure?: ProxyErrorBody | null) => {
    console.error("[AJN PLAYBACK] error", meta, err);
    if (!nowPlaying) return;
    const mediaPath = nowPlaying.archivePath ?? nowPlaying.src ?? '';
    const isArchiveMedia = archiveIdentifierFromPath(mediaPath) !== null;
    const itemSpecificFailure = Boolean(proxyFailure && classifyArchiveFailure(502, proxyFailure) === 'definite');
    if (isArchiveMedia && !itemSpecificFailure) {
      const latestStatus = await refreshArchiveStatus();
      if (shouldHoldForArchiveOutage(latestStatus.state, true, itemSpecificFailure, getLastArchiveProgressAt(nowPlaying.src ?? nowPlaying.archivePath))) {
        if (skipTimerRef.current) window.clearTimeout(skipTimerRef.current);
        skipTimerRef.current = null;
        playerWrapRef.current?.querySelector<HTMLMediaElement>("audio, video")?.pause();
        setArchivePausedForOutage(true);
        return;
      }
    }
    failureContextRef.current = proxyFailure ?? null;
    const waitMs = archiveRetryWaitMs(proxyFailure);
    if (waitMs > 0) retryNotBeforeRef.current = Math.max(retryNotBeforeRef.current, Date.now() + waitMs);
    failuresRef.current += 1;
    if (shouldStopAfterConsecutiveFailures(failuresRef.current)) {
      if (skipTimerRef.current) window.clearTimeout(skipTimerRef.current);
      skipTimerRef.current = null;
      const failedMedia = playerWrapRef.current?.querySelector("audio, video") as HTMLMediaElement | null;
      failedMedia?.pause();
      stoppedInstanceRef.current = nowPlaying;
      setPlaybackStopped(true);
      reportTelemetry({
        event: "playback.stopped_after_failures",
        guideId: nowPlaying.guideId ?? null,
        channelId: nowPlaying.channelId ?? null,
        programId: nowPlaying.programId ?? null,
        titleId: titleIdOf(nowPlaying.channelId, nowPlaying.title),
        sourceId: nowPlaying.sourceId ?? null,
        assetId: nowPlaying.assetId ?? null,
        archiveIdentifier: archiveIdentifierFromPath(nowPlaying.archivePath ?? nowPlaying.src),
        mediaPath: nowPlaying.archivePath ?? nowPlaying.src ?? null,
        proxyRequestId: failureContextRef.current?.proxyRequestId ?? null,
        reason: `consecutive_failures_${MAX_CONSECUTIVE_PLAYBACK_FAILURES}`,
      });
      return;
    }
    const delay = SKIP_AFTER_ERROR_MS;
    skipTimerRef.current = window.setTimeout(() => void advance("error"), delay);
  }, [advance, meta, nowPlaying, refreshArchiveStatus]);

  useEffect(() => {
    if (!playbackStopped || stoppedInstanceRef.current === nowPlaying) return;
    failuresRef.current = 0;
    failureContextRef.current = null;
    failedRef.current.clear();
    advancingForRef.current = null;
    stoppedInstanceRef.current = null;
    setPlaybackStopped(false);
  }, [nowPlaying, playbackStopped]);

  useEffect(() => {
    setArchivePausedForOutage(false);
    setRetryPosition(null);
  }, [nowPlaying]);

  const retryNow = useCallback(() => {
    if (retryWaitTimerRef.current) window.clearTimeout(retryWaitTimerRef.current);
    retryWaitTimerRef.current = null;
    setRetryWaitUntil(null);
    retryNotBeforeRef.current = 0;
    const current = latestRef.current;
    const media = playerWrapRef.current?.querySelector<HTMLMediaElement>("audio, video");
    const position = retryStartAtSeconds(
      media?.currentTime,
      getLastArchiveProgressPosition(current?.src ?? current?.archivePath),
    );
    if (current && position !== null) {
      setRetryPosition({ key: targetKey(current), seconds: position });
    }
    failuresRef.current = 0;
    failureContextRef.current = null;
    stoppedInstanceRef.current = null;
    failedRef.current.clear();
    advancingForRef.current = null;
    if (skipTimerRef.current) window.clearTimeout(skipTimerRef.current);
    skipTimerRef.current = null;
    setPlaybackStopped(false);
    setArchivePausedForOutage(false);
    setRetryNonce((n) => n + 1);
  }, []);

  // Retry: if the storage host is still paused, wait it out visibly instead of failing instantly.
  const retryCurrent = useCallback(() => {
    const wait = retryNotBeforeRef.current - Date.now();
    if (wait <= 0) { retryNow(); return; }
    if (retryWaitTimerRef.current) window.clearTimeout(retryWaitTimerRef.current);
    setRetryWaitUntil(Date.now() + wait);
    retryWaitTimerRef.current = window.setTimeout(retryNow, wait + 250);
  }, [retryNow]);

  useEffect(() => {
    if (retryWaitUntil === null) return;
    const t = window.setInterval(() => setRetryClock(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [retryWaitUntil]);

  // A different program cancels a pending wait; unmount clears the timer.
  useEffect(() => () => {
    if (retryWaitTimerRef.current) window.clearTimeout(retryWaitTimerRef.current);
    retryWaitTimerRef.current = null;
  }, [nowPlaying]);
  useEffect(() => { setRetryWaitUntil(null); retryNotBeforeRef.current = 0; }, [nowPlaying]);
  const retryWaitSeconds = retryWaitUntil === null ? 0 : Math.max(0, Math.ceil((retryWaitUntil - retryClock) / 1000));

  useEffect(() => {
    if (!archivePausedForOutage) return;
    return scheduleArchiveOutageRetry({
      onRetry: retryCurrent,
      delayMs: SLOW_RETRY_MS,
      setTimeoutImpl: (callback, delay) => window.setTimeout(callback, delay),
      clearTimeoutImpl: (handle) => window.clearTimeout(handle as number),
    });
  }, [archivePausedForOutage, nowPlaying, retryCurrent]);

  useEffect(() => {
    if (!archivePausedForOutage || archiveState !== 'ok') return;
    // The failed media request was held as an outage, not recorded as a dead item.
    // Remounting the same source restarts the normal player pipeline automatically.
    retryCurrent();
  }, [archivePausedForOutage, archiveState, retryCurrent]);

  if (!nowPlaying) {
    return (
      <div data-testid="player-empty" className="mx-auto flex max-w-md flex-col items-center gap-4 rounded-xl border border-neutral-800 bg-neutral-900/60 p-8 text-center">
        <PlayCircle className="h-10 w-10 text-sky-400" aria-hidden="true" />
        <div>
          <h2 className="text-lg font-semibold text-neutral-50">Nothing playing yet</h2>
          <p className="mt-1 text-sm text-neutral-400">Playback starts when you pick a programme. Open today's list to see what is on and tap anything to watch or listen.</p>
        </div>
        <div className="flex w-full flex-col gap-2">
          <button type="button" onClick={() => onNavigate?.("today")} data-testid="player-open-guide" className="w-full rounded-lg bg-sky-500 px-4 py-3 text-sm font-semibold text-white hover:bg-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300">Open Guide</button>
          <button type="button" onClick={() => onNavigate?.("tv-guide")} className="w-full rounded-lg border border-neutral-700 px-4 py-2.5 text-sm text-neutral-200 hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">Full time grid</button>
        </div>
      </div>
    );
  }

  const overlayText = captionState.phase === "ready" ? captionState.current?.text.trim() : "";
  const captionOverlaySlot = captionOverlayOn && !nativeSubtitlesShowing && overlayText
    ? <div data-testid="caption-overlay" aria-live="off" className="pointer-events-none absolute bottom-16 left-1/2 z-20 line-clamp-2 w-max max-w-[90%] -translate-x-1/2 rounded bg-black/80 px-3 py-1 text-center text-white shadow-lg">{overlayText}</div>
    : null;
  const playerElement = (
    <Fragment key={retryNonce}>
      <MinimalPlayer
        onRetry={retryCurrent}
        onBackToGuide={() => onNavigate?.("tv-guide")}
        src={nowPlaying.src}
        title={nowPlaying.title}
        mediaType={nowPlaying.mediaType ?? "video"}
        nowPlaying={retryPlayerMedia}
        archiveMusicMode={archiveMusicOn}
        archiveMusicRecentlyPlayed={archiveMusicRecentlyPlayed}
        archiveMusicUpcoming={archiveMusicUpcoming}
        onResumeRecentlyPlayed={resumeArchiveRecent}
        onSelectUpcoming={selectArchiveUpcoming}
        isFavorite={isFavorite}
        onToggleFavorite={onToggleFavorite}
        onProgramEnded={() => void advance("ended")}
        resolveNext={resolveNext}
        onPrev={nowPlaying.channelId ? () => void goPrev() : undefined}
        onNext={() => void advance("ended")}
        onPlayEvent={() => { failuresRef.current = 0; failureContextRef.current = null; stoppedInstanceRef.current = null; advancingForRef.current = null; setPlaybackStopped(false); failedRef.current.clear(); console.log("[AJN PLAYBACK] play", meta); }}
        onPauseEvent={() => console.log("[AJN PLAYBACK] pause", meta)}
        onErrorEvent={onError}
        overlaySlot={captionOverlaySlot}
        autoplayBlockedLabel={nowPlaying.channelId === "rush-vod" ? "Next hour ready — tap Play" : undefined}
        onProgressEvent={(positionSeconds: number, durationSeconds?: number) => {
          const itemId = nowPlaying.assetId || nowPlaying.programId || nowPlaying.sourceId || nowPlaying.archivePath || nowPlaying.src;
          onProgress?.(itemId, positionSeconds, durationSeconds);
        }}
      />
    </Fragment>
  );
  const playerMetadata = (
    <>
      {archivePausedForOutage && (
        <div role="alert" data-testid="archive-playback-paused" className="rounded-lg border border-amber-500/60 bg-amber-950/40 p-4 text-amber-100">
          <p className="font-semibold">Playback is paused temporarily. We’ll retry the same item every 30 seconds.</p>
        </div>
      )}
      {!archiveMusicOn && <FullShowStatus />}
      <JimboMovieNotesPanel mediaRef={nowPlaying.archivePath ?? nowPlaying.src} />
      {stationTheme && <StationBanner theme={stationTheme} title={nowPlaying.title} subtitle={nowPlaying.subtitle} />}
      {!archiveMusicOn && onToggleFavorite && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span className="min-w-0 basis-full truncate text-sm font-semibold text-neutral-100 sm:basis-auto sm:flex-1" data-testid="player-title">{nowPlaying.title}</span>
          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <button type="button" data-testid="player-heart" aria-pressed={isFavorite} onClick={onToggleFavorite}
              aria-label={isFavorite ? `Remove ${nowPlaying.title} from favorites` : `Add ${nowPlaying.title} to favorites`}
              title={isFavorite ? "Remove from Favorites" : "Add to Favorites"}
              className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 ${isFavorite ? "border-rose-500/60 bg-rose-500/10 text-rose-300" : "border-neutral-700 text-neutral-300 hover:border-rose-500/50 hover:text-rose-300"}`}>
              <Heart className={`h-4 w-4 ${isFavorite ? "fill-rose-500 text-rose-500" : ""}`} aria-hidden="true" />
              {isFavorite ? "Favorited" : "Favorite"}
            </button>
            {onToggleWatchLater && (
              <button type="button" data-testid="player-watch-later" aria-pressed={isWatchLater} onClick={onToggleWatchLater}
                aria-label={isWatchLater ? `Remove ${nowPlaying.title} from Watch Later` : `Save ${nowPlaying.title} to Watch Later`}
                title={isWatchLater ? "Remove from Watch Later" : "Save to Watch Later"}
                className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${isWatchLater ? "border-sky-500/60 bg-sky-500/10 text-sky-300" : "border-neutral-700 text-neutral-300 hover:border-sky-500/50 hover:text-sky-300"}`}>
                <Bookmark className={`h-4 w-4 ${isWatchLater ? "fill-sky-500 text-sky-500" : ""}`} aria-hidden="true" />
                {isWatchLater ? "Saved" : "Watch Later"}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
  const playbackFailure = playbackStopped ? (
    <div role="alert" data-testid="playback-stopped-after-failures" className="rounded-lg border border-amber-500/60 bg-amber-950/40 p-4 text-amber-100">
      <p className="font-semibold">Playback stopped after {MAX_CONSECUTIVE_PLAYBACK_FAILURES} consecutive failures.</p>
      <button type="button" onClick={retryCurrent} disabled={retryWaitUntil !== null} data-testid="retry-this-item" className="mt-3 rounded-md border border-amber-300/60 px-4 py-2 text-sm font-semibold hover:bg-amber-900/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 disabled:cursor-wait disabled:opacity-70">
        {retryWaitUntil !== null ? `Retrying in ${retryWaitSeconds} s…` : "Retry this item"}
      </button>
      {retryWaitUntil !== null && (
        <p className="mt-2 text-xs text-amber-200/90" aria-live="polite">The Archive storage server for this file timed out, so the app paused requests to it. Retrying automatically when the pause ends.</p>
      )}
    </div>
  ) : null;
  const videoControls = !archiveMusicOn ? (
    <div className="flex min-h-0 flex-wrap items-center gap-2">
      <SubtitleToggle getVideo={getPlayerVideo} onNativeModeChange={reportNativeSubtitleMode} />
      {captionState.phase !== "off" && (
        <button
          type="button"
          data-testid="caption-overlay-toggle"
          aria-pressed={captionOverlayOn}
          disabled={nativeSubtitlesShowing}
          title={nativeSubtitlesShowing ? "The in-player overlay is disabled while English subtitles are showing." : captionOverlayOn ? "Turn the in-player caption overlay off" : "Turn the in-player caption overlay on"}
          onClick={() => { const next = !captionOverlayOn; setCaptionOverlayOn(next); writeCaptionOverlayPreference(next); }}
          className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:cursor-not-allowed disabled:opacity-50 ${captionOverlayOn ? "border-sky-500/60 bg-sky-950/50 text-sky-100" : "border-neutral-700 text-neutral-300 hover:bg-neutral-800"}`}
        >
          CC overlay {captionOverlayOn ? "On" : "Off"}
        </button>
      )}
    </div>
  ) : null;
  const radioCaptions = !archiveMusicOn && nowPlaying.channelId === "archive-infowars-radio"
    ? <RadioCaptionPanel identifier={nowPlaying.sourceId} getAudio={() => playerWrapRef.current?.querySelector("audio") ?? null} />
    : null;
  const secondaryPlayerInfo = (
    <>
      {radioCaptions}
      {!archiveMusicOn && <AvSyncControls nowPlaying={nowPlaying} onPlay={onSelectProgram} onNavigate={onNavigate} variant="compact" />}
      {nowPlaying.channelId === "rush-vod" && upNextLabel(upNext, rushProgramDate(String(nowPlaying.programId ?? ""))) && (
        <p className="text-xs text-neutral-400" aria-live="polite" data-testid="rush-up-next">
          {upNextLabel(upNext, rushProgramDate(String(nowPlaying.programId ?? "")))}
        </p>
      )}
      {!archiveMusicOn && (import.meta as any).env?.DEV && (
        <details aria-label="Developer playback diagnostics" className="rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-xs font-mono">
          <summary className="cursor-pointer text-neutral-400">Developer playback identity</summary>
          <pre className="mt-2 text-neutral-300">{JSON.stringify(meta, null, 2)}</pre>
        </details>
      )}
    </>
  );
  // the flyout only exists when there is something to show in it (podcasts have no episode note, so no empty box)
  const hasEpisodeNote = Boolean(radioCaptions) || (!archiveMusicOn && nowPlaying.channelId === "ajn-radio")
    || (nowPlaying.channelId === "rush-vod" && Boolean(upNextLabel(upNext, rushProgramDate(String(nowPlaying.programId ?? "")))));
  const browsePanel = !archiveMusicOn
    ? <BrowsePanel upcoming={browseUpcoming} recent={browseRecent} onSelectUpcoming={selectArchiveUpcoming} onResumeRecent={resumeArchiveRecent} onPlayProgram={onSelectProgram} onNavigate={(d) => onNavigate?.(d)} />
    : null;
  const isAudioPage = nowPlaying.mediaType === "audio" || archiveMusicOn;

  if (isAudioPage) {
    return (
      <div data-testid="player-audio-page" className="ajn-audio-page flex h-full min-h-0 flex-col gap-2 overflow-y-auto overscroll-contain">
        {playerMetadata}
        <div ref={playerWrapRef} style={stationTheme ? { borderLeft: `3px solid ${stationTheme.accentColor}`, borderRadius: 12, background: `linear-gradient(180deg, ${stationTheme.themeColor}66, transparent 60%)` } : undefined}>{playerElement}</div>
        {playbackFailure}
        {videoControls}
        <PlayerDock items={[
          ...(browsePanel ? [{ key: "up-next", label: "Up Next / On Now", content: browsePanel }] : []),
          ...(captionState.phase !== "off" ? [{ key: "headlines", label: "Headlines & captions", content: <CaptionPanel state={captionState} /> }] : []),
          ...(hasEpisodeNote ? [{ key: "episode-note", label: "Episode note", content: secondaryPlayerInfo }] : []),
        ]} />
      </div>
    );
  }

  const captionPanel = captionState.phase === "off" ? null : <CaptionPanel state={captionState} variant="sidebar" />;
  const widgetList: WidgetSpec[] = [
    { key: "now-playing", title: "Now playing", defaultOpenWide: true, defaultOpenNarrow: true, content: <>{playerMetadata}{playbackFailure}</> },
    ...(browsePanel ? [{ key: "up-next", title: "Up Next / On Now", defaultOpenWide: true, content: browsePanel } as WidgetSpec] : []),
    ...(captionPanel ? [{ key: "headlines", title: "Headlines & captions", content: captionPanel } as WidgetSpec] : []),
    { key: "episode-note", title: "Episode note", content: secondaryPlayerInfo },
  ];
  const stageStyle = stationTheme ? { borderLeft: `3px solid ${stationTheme.accentColor}`, borderRadius: 12, background: `linear-gradient(180deg, ${stationTheme.themeColor}66, transparent 60%)` } : undefined;

  return (
    <div data-testid="player-page-layout" data-caption-phase={captionState.phase} className="ajn-player-page-layout">
      <div className="ajn-player-page-left">
        <div ref={playerWrapRef} className="ajn-player-page-video" style={stageStyle}>{playerElement}</div>
        <div className="fp-transport" data-testid="player-transport">{videoControls}</div>
      </div>
      <div className="ajn-player-page-right scroll-region" data-testid="player-widgets" aria-label="Player details">
        <PlayerWidgets tab="player" widgets={widgetList} />
      </div>
    </div>
  );
}
