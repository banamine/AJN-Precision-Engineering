import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DIAL_MAX, DIAL_SLIDER_STEP, dialFromGain, gainFromDial, dialText } from '../utils/volumeScale';
import FixedQueueViewport from "./FixedQueueViewport";
import { createScrubber } from "../utils/seekScrub";
import { skipMedia, skipLabel, skipAriaLabel, DOCK_SKIP_BACK_SECONDS, DOCK_SKIP_FORWARD_SECONDS } from "../utils/podcastSkip";
import { usePodcastAdSkip, type AdSkipSource } from "../hooks/usePodcastAdSkip";
import { AdSkipPanel } from "./AdSkipPanel";
import { usePodcastSpeed } from "../hooks/usePodcastSpeed";
import { useRadioPresets } from "../utils/radioPresets";
import { requestRadioTune } from "../utils/radioDock";
import { Play, Pause, Volume2, VolumeX, Maximize, Minimize, PictureInPicture2, AudioLines, ChevronDown, SkipBack, SkipForward, Rewind, FastForward, Repeat1, Heart, Mic, Radio, Music2 } from "lucide-react";
import type { AnalyzerState } from "./AudioVisualizerOverlay";
import type { Program, RecentlyPlayedItem } from "../types";
import { cleanArchiveMusicFilename } from "../utils/archiveMusicTitle";

/** iPhone/iPad Safari ignores script volume (it is read-only), so a slider there would do nothing. Hide it only there. */
const IOS_VOLUME_LOCKED = typeof navigator !== 'undefined'
  && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1));

export const HUD_HIDE_MS = 2500;

function archiveRowPresentation(item: {
  title?: string;
  subtitle?: string;
  archivePath?: string;
  src?: string;
  mediaUrl?: string;
}) {
  const cleaned = cleanArchiveMusicFilename(item.archivePath || item.src || item.mediaUrl || item.title);
  return {
    title: cleaned.title || item.title || "Untitled",
    artist: cleaned.artist || item.subtitle || "",
    rawFilename: cleaned.rawFilename || item.title || "Untitled",
  };
}

export function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

interface PlayerChromeProps {
  /** Skip-silence control for podcasts (hidden for everything else). */
  silenceSkip?: { state: "hidden" | "unreadable" | "off" | "on"; savedSec: number; toggle: () => void };
  /** Podcast episode being played (ad-break prompt + ad-seconds line). Omit/null for everything else. */
  adSkipSource?: AdSkipSource | null;
  mediaRef: React.RefObject<HTMLMediaElement | null>;
  containerRef: React.RefObject<HTMLElement | null>;
  /** Changes whenever a new media element is mounted, so listeners re-attach. */
  sourceKey: string;
  isVideo: boolean;
  isPlaying: boolean;
  isMuted: boolean;
  volume: number;
  isFullscreen: boolean;
  statusText: string;
  title?: string;
  channelName?: string;
  subtitle?: string;
  onTogglePlay: () => void;
  onToggleMute: () => void;
  onVolume: (v: number) => void;
  onToggleFullscreen: () => void;
  visualizerOn: boolean;
  /** Live Radio briefing reserves a visible visualizer strip, so the toggle is intentionally locked on. */
  visualizerLockedOn?: boolean;
  onToggleVisualizer: () => void;
  analyzerState: AnalyzerState;
  diagnosticsOpen: boolean;
  /** when absent the pill is a plain status light (no diagnostics drawer) */
  onToggleDiagnostics?: () => void;
  /** Audio bar only. */
  thumbnailUrl?: string;
  onThumbnailError?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  repeatOne?: boolean;
  onToggleRepeat?: () => void;
  archiveMusicMode?: boolean;
  archiveMusicTitle?: string;
  archiveMusicArtist?: string;
  archiveMusicRawFilename?: string;
  archiveMusicRecentlyPlayed?: readonly RecentlyPlayedItem[];
  archiveMusicUpcoming?: readonly Program[];
  onResumeRecentlyPlayed?: (item: RecentlyPlayedItem) => void;
  onSelectUpcoming?: (program: Program) => void;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
}

const PILL: Record<AnalyzerState, { dot: string; text: string; label: string }> = {
  active: { dot: "bg-emerald-400", text: "text-sky-300", label: "Analyzer Active" },
  idle: { dot: "border border-neutral-500", text: "text-neutral-400", label: "Idle / Bypass" },
  unavailable: { dot: "border border-neutral-600", text: "text-neutral-500", label: "Analyzer Unavailable" },
};

/**
 * Floating metadata HUD (top) and transport bar (bottom) for MinimalPlayer.
 * Video: both overlay the picture and auto-hide after 2.5 s of inactivity while playing.
 * Audio: the transport renders inline (there is no picture to overlay) and never hides.
 * Time/duration are read from the media element itself, not from React state ticks.
 */
export function PlayerChrome(p: PlayerChromeProps) {
  const [time, setTime] = useState({ t: 0, d: NaN, b: 0 });
  const [draft, setDraft] = useState<number | null>(null);
  const mediaRefForSeek = p.mediaRef;
  const scrubber = useMemo(() => createScrubber({
    commit: (sec) => { const m = mediaRefForSeek.current; if (m) { try { m.currentTime = sec; } catch { /* not seekable yet */ } } },
    onDraft: setDraft,
  }), [mediaRefForSeek]);
  useEffect(() => () => scrubber.cancel(), [scrubber]);
  const [visible, setVisible] = useState(true);
  const [pip, setPip] = useState(false);
  const hideTimer = useRef<number | null>(null);
  const hoverRef = useRef(false);
  const playingRef = useRef(p.isPlaying);
  playingRef.current = p.isPlaying;

  // Read the playhead directly from the DOM node.
  useEffect(() => {
    const m = p.mediaRef.current;
    if (!m) return;
    const read = () => {
      let b = 0;
      try { if (m.buffered.length) b = m.buffered.end(m.buffered.length - 1); } catch { /* ignore */ }
      setTime({ t: m.currentTime, d: m.duration, b });
    };
    read();
    const evs = ["timeupdate", "durationchange", "loadedmetadata", "progress", "seeked", "emptied"];
    evs.forEach((e) => m.addEventListener(e, read));
    const onEnter = () => setPip(true);
    const onLeave = () => setPip(false);
    m.addEventListener("enterpictureinpicture", onEnter);
    m.addEventListener("leavepictureinpicture", onLeave);
    return () => {
      evs.forEach((e) => m.removeEventListener(e, read));
      m.removeEventListener("enterpictureinpicture", onEnter);
      m.removeEventListener("leavepictureinpicture", onLeave);
    };
  }, [p.mediaRef, p.sourceKey]);

  const clearTimer = () => { if (hideTimer.current !== null) { window.clearTimeout(hideTimer.current); hideTimer.current = null; } };
  const wake = useCallback(() => {
    setVisible(true);
    clearTimer();
    hideTimer.current = window.setTimeout(() => {
      if (playingRef.current && !hoverRef.current) setVisible(false);
    }, HUD_HIDE_MS);
  }, []);

  // Activity anywhere on the player wakes the overlays.
  useEffect(() => {
    const box = p.containerRef.current;
    if (!box || !p.isVideo) return;
    const evs = ["mousemove", "pointerdown", "touchstart", "focusin", "keydown"];
    evs.forEach((e) => box.addEventListener(e, wake, { passive: true }));
    return () => { evs.forEach((e) => box.removeEventListener(e, wake)); clearTimer(); };
  }, [p.containerRef, p.isVideo, wake]);

  // Paused → always visible; resuming starts the hide countdown.
  useEffect(() => {
    if (!p.isVideo) return;
    if (!p.isPlaying) { clearTimer(); setVisible(true); } else wake();
  }, [p.isPlaying, p.isVideo, wake]);

  // Smooth playhead: timeupdate only fires ~4x a second, so while playing also follow the clock every frame (re-render only when it moved ≥ 50 ms).
  useEffect(() => {
    const m = p.mediaRef.current;
    if (!p.isPlaying || !m) return;
    let raf = 0;
    const tick = () => { setTime((cur) => (Math.abs(cur.t - m.currentTime) < 0.05 ? cur : { ...cur, t: m.currentTime })); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [p.isPlaying, p.mediaRef]);

  // LIVE only when the browser reports an endless duration (a real live stream). While metadata is still
  // loading (or a stalled archive file never reports one) the duration is NaN/0: that is "unknown", never LIVE.
  const live = time.d === Infinity;
  const noDuration = !(Number.isFinite(time.d) && time.d > 0);
  // While the bar is being dragged the thumb and clock follow the DRAFT; the media is sought once, on release (see utils/seekScrub.ts).
  const shownT = draft !== null && !noDuration ? Math.min(draft, time.d) : time.t;
  // 0.1 s resolution (the old 1000-step bar moved 10 s per notch on a 3-hour show)
  const seekMax = noDuration ? 1 : Math.max(1, Math.round(time.d * 10));
  const seekText = noDuration ? "unknown" : `${formatClock(shownT)} of ${formatClock(time.d)}`;
  const pct = noDuration ? 0 : Math.min(100, (shownT / time.d) * 100);
  const bufPct = noDuration ? 0 : Math.min(100, (time.b / time.d) * 100);
  const clockLabel = live ? <span className="text-red-400">LIVE ●</span> : noDuration ? <span className="text-neutral-400">Loading…</span> : `${formatClock(shownT)} / ${formatClock(time.d)}`;
  const canPip = p.isVideo && typeof document !== "undefined" && (document as Document & { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled === true;

  const togglePip = async () => {
    const m = p.mediaRef.current as HTMLVideoElement | null;
    if (!m) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await m.requestPictureInPicture();
    } catch { /* browser refused; leave the button state to the PiP events */ }
  };

  const seek = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!noDuration) scrubber.update(Number(e.target.value) / 10);
  };

  const btn = "flex h-8 w-8 shrink-0 sm:h-9 sm:w-9 items-center justify-center rounded-lg text-neutral-100 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400";
  const fade = p.isVideo ? `transition-opacity duration-300 ${visible ? "opacity-100" : "opacity-0 pointer-events-none"}` : "";
  const hasMeta = Boolean(p.title || p.channelName);
  const visualizerPressed = Boolean(p.visualizerOn || p.visualizerLockedOn);
  const visualizerLabel = p.visualizerLockedOn
    ? "Visualizer stays on while the Daily Briefing is displayed"
    : p.visualizerOn ? "Hide visualizer" : "Show visualizer";

  const transport = (
    <div
      data-testid="player-transport"
      onMouseEnter={() => { hoverRef.current = true; wake(); }}
      onMouseLeave={() => { hoverRef.current = false; wake(); }}
      className={`flex flex-wrap items-center gap-x-1.5 gap-y-0.5 p-2 ${p.isVideo ? "rounded-xl border border-neutral-800/80 bg-neutral-950/85 backdrop-blur-md" : ""} ${
        p.isVideo ? `absolute inset-x-2 bottom-2 z-20 sm:inset-x-3 sm:bottom-3 ${fade}` : "relative"
      }`}
    >
      <button type="button" className={btn} onClick={p.onTogglePlay} aria-label={p.isPlaying ? "Pause" : "Play"} title="Play/Pause (Space)">
        {p.isPlaying ? <Pause className="h-4 w-4 sm:h-5 sm:w-5" /> : <Play className="h-4 w-4 sm:h-5 sm:w-5" />}
      </button>
      <div className="group flex items-center">
        <button
          type="button"
          data-testid="mute-button"
          data-muted={p.isMuted ? "true" : "false"}
          className={`${btn} relative ${
            p.isMuted
              ? "mute-indicator-ring text-red-100 bg-red-950/50"
              : ""
          }`}
          onClick={p.onToggleMute}
          aria-label={p.isMuted ? "Muted — click to unmute" : "Unmuted — click to mute"}
          aria-pressed={p.isMuted}
          title={p.isMuted ? "Muted — click to unmute (M)" : "Mute (M)"}
        >
          {p.isMuted ? <VolumeX className="h-4 w-4 sm:h-5 sm:w-5 text-red-400" /> : <Volume2 className="h-4 w-4 sm:h-5 sm:w-5" />}
          <span className="sr-only">{p.isMuted ? "Muted" : "Unmuted"}</span>
        </button>
        <input
          type="range" min={0} max={DIAL_MAX} step={DIAL_SLIDER_STEP}
          value={dialFromGain(p.isMuted ? 0 : p.volume)} aria-valuetext={dialText(p.isMuted ? 0 : p.volume)}
          onChange={(e) => p.onVolume(gainFromDial(Number(e.target.value)))}
          aria-label="Volume"
          className="hidden h-1 w-0 cursor-pointer appearance-none overflow-hidden rounded bg-neutral-700 accent-[#E06D3B] opacity-0 transition-all duration-200 group-hover:ml-1 group-hover:w-20 group-hover:opacity-100 group-focus-within:ml-1 group-focus-within:w-20 group-focus-within:opacity-100 sm:block"
        />
      </div>
      <span className="ml-auto shrink-0 font-mono text-[11px] sm:ml-0 tabular-nums text-neutral-200 sm:text-xs" data-testid="player-time">
        {clockLabel}
      </span>
      <div className="relative order-first mx-1 h-6 w-full min-w-0 basis-full sm:order-none sm:w-auto sm:flex-1 sm:basis-0">
        <div className="pointer-events-none absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded bg-neutral-700/80">
          <div className="absolute inset-y-0 left-0 bg-neutral-500/70" style={{ width: `${bufPct}%` }} />
          <div className="absolute inset-y-0 left-0 bg-sky-400" style={{ width: `${pct}%` }} />
        </div>
        {draft !== null && !noDuration && <span data-testid="seek-bubble" aria-hidden="true" className="pointer-events-none absolute -top-7 z-20 -translate-x-1/2 rounded-md bg-black/85 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-white ring-1 ring-white/20" style={{ left: `${Math.min(96, Math.max(4, pct))}%` }}>{formatClock(shownT)}</span>}
        <input
          type="range" min={0} max={seekMax} step={1}
          value={Math.round(shownT * 10)} aria-valuetext={seekText}
          onChange={seek}
          onPointerDown={() => scrubber.begin()}
          onPointerUp={() => scrubber.end()}
          onPointerCancel={() => scrubber.end()}
          onBlur={() => scrubber.end()}
          disabled={noDuration}
          aria-label="Seek"
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
        />
      </div>
      <button
        type="button"
        data-testid="analyzer-pill"
        data-state={p.analyzerState}
        onClick={p.onToggleDiagnostics}
        disabled={!p.onToggleDiagnostics}
        aria-label={PILL[p.analyzerState].label}
        className={`flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-1.5 text-xs sm:h-9 sm:px-2 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${PILL[p.analyzerState].text}`}
      >
        <span className={`h-2 w-2 rounded-full ${PILL[p.analyzerState].dot}`} />
        <span className="hidden whitespace-nowrap md:inline">{PILL[p.analyzerState].label}</span>
        {p.onToggleDiagnostics && <ChevronDown className={`hidden h-3.5 w-3.5 transition-transform md:block ${p.diagnosticsOpen ? "rotate-180" : ""}`} />}
      </button>
      <button
        type="button"
        disabled={p.visualizerLockedOn}
        className={`${btn} ${visualizerPressed ? "bg-sky-500/20 text-sky-300" : ""} ${p.visualizerLockedOn ? "cursor-not-allowed opacity-80" : ""}`}
        onClick={p.onToggleVisualizer}
        aria-pressed={visualizerPressed}
        aria-label={visualizerLabel}
        title={visualizerLabel}
      >
        <AudioLines className="h-4 w-4 sm:h-5 sm:w-5" />
      </button>
      {canPip && (
        <button type="button" className={`${btn} hidden sm:flex ${pip ? "bg-sky-500/20 text-sky-300" : ""}`} onClick={togglePip} aria-pressed={pip} aria-label={pip ? "Exit Picture-in-Picture" : "Picture-in-Picture"} title="Picture-in-Picture">
          <PictureInPicture2 className="h-4 w-4 sm:h-5 sm:w-5" />
        </button>
      )}
      {p.isVideo && (
        <button type="button" className={btn} onClick={p.onToggleFullscreen} aria-label={p.isFullscreen ? "Exit fullscreen" : "Fullscreen"} title="Fullscreen (F)">
          {p.isFullscreen ? <Minimize className="h-4 w-4 sm:h-5 sm:w-5" /> : <Maximize className="h-4 w-4 sm:h-5 sm:w-5" />}
        </button>
      )}
    </div>
  );

  // Skip chips: every tap shows what it did ("+30s → 12:34 / 45:00") for about 1.5 s, so the person can see the jump size and where they landed.
  const [skipFlash, setSkipFlash] = useState<{ n: number; text: string } | null>(null);
  const flashTimer = useRef<number | null>(null);
  useEffect(() => () => { if (flashTimer.current) window.clearTimeout(flashTimer.current); }, []);
  const adSkip = usePodcastAdSkip(() => p.mediaRef.current, p.adSkipSource ?? null);
  const skip = (d: number) => {
    const m = p.mediaRef.current;
    if (!m || noDuration) return;
    const from = m.currentTime;
    const target = skipMedia(m, d);
    if (target !== null) adSkip.noteSeek(from, target);
    if (target === null) { setSkipFlash({ n: Date.now(), text: "Can't skip: this item has no length yet" }); }
    else setSkipFlash({ n: Date.now(), text: `${skipLabel(d)} → ${formatClock(target)} / ${formatClock(m.duration)}` });
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setSkipFlash(null), 1500);
  };
  // Audio deck (AJN console): its own row under the stage, so it never covers the visualizer or the art.
  // Live radio is the only caller that locks the visualizer on; a podcast is the only item with an ad-skip source.
  const isRadio = Boolean(p.visualizerLockedOn);
  const isPodcast = !isRadio && Boolean(p.adSkipSource);
  const { speed, cycle: cycleSpeed } = usePodcastSpeed(p.mediaRef, isPodcast && !p.isVideo, p.sourceKey);
  const presets = useRadioPresets();
  const mode = isRadio ? { label: "Live Radio", Icon: Radio } : isPodcast ? { label: "Podcast", Icon: Mic } : { label: "Audio", Icon: Music2 };
  const showSeek = !isRadio && !live;
  const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E06D3B]";
  const key = `inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-black px-3 text-xs font-semibold tabular-nums text-neutral-100 transition hover:border-white/25 disabled:cursor-default disabled:opacity-30 ${focusRing}`;
  const latched = "!border-[#E06D3B] text-[#F9A56D]";
  const stepPrev = isRadio ? () => requestRadioTune({ step: -1 }) : p.onPrev;
  const stepNext = isRadio ? () => requestRadioTune({ step: 1 }) : p.onNext;
  const prevLabel = isRadio ? "Previous preset station" : "Previous track";
  const nextLabel = isRadio ? "Next preset station" : "Next track";
  const audioBar = (
    <div data-testid="audio-controls" className="@container relative z-10 bg-black p-2 sm:p-3">
      <div data-testid="player-transport" data-mode={isRadio ? "radio" : isPodcast ? "podcast" : "audio"} onMouseEnter={() => { hoverRef.current = true; }} onMouseLeave={() => { hoverRef.current = false; }}
        className="grid grid-cols-1 gap-x-6 gap-y-3 rounded-xl border border-white/[0.08] bg-[#0D0E12] p-3 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {/* left: mode badge, artwork + metadata, scrubber or LIVE strip */}
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em]">
            <span data-testid="deck-mode" className="inline-flex shrink-0 items-center gap-1.5 text-neutral-200"><mode.Icon className="h-3.5 w-3.5 text-[#E06D3B]" aria-hidden="true" />{mode.label}</span>
            <span aria-hidden="true" className="h-px flex-1 bg-white/[0.08]" />
            <span data-testid="player-status" className="truncate text-[#f3c15a]">{p.statusText}</span>
          </div>
          <div className="flex min-w-0 items-center gap-3">
            {p.thumbnailUrl
              ? <img src={p.thumbnailUrl} alt="" onError={p.onThumbnailError} data-testid="audio-bar-thumb" className="h-16 w-16 shrink-0 rounded-lg border border-white/[0.08] object-cover" />
              : <div aria-hidden="true" data-testid="audio-bar-placeholder" className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-black text-base font-bold text-neutral-300">{(p.title || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "♪"}</div>}
            <div className="min-w-0">
              <div className="line-clamp-2 text-base font-semibold leading-snug text-neutral-100" data-testid="audio-bar-title">{p.title || "Untitled"}</div>
              <div className="truncate text-xs text-neutral-400">{p.subtitle || p.channelName || ""}</div>
            </div>
          </div>
          {showSeek ? (
            <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-neutral-300">
              <span data-testid="player-time" className="shrink-0">{clockLabel}</span>
              <div className="relative mx-1 h-8 min-w-0 flex-1">
                <div className="pointer-events-none absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded bg-white/10">
                  <div className="absolute inset-y-0 left-0 bg-white/20" style={{ width: `${bufPct}%` }} />
                  <div className="absolute inset-y-0 left-0 bg-[#E06D3B]" style={{ width: `${pct}%` }} />
                </div>
                {!noDuration && <span aria-hidden="true" className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-neutral-100" style={{ left: `${pct}%` }} />}
                {draft !== null && !noDuration && <span data-testid="seek-bubble" aria-hidden="true" className="pointer-events-none absolute -top-6 z-20 -translate-x-1/2 rounded-md bg-black px-1.5 py-0.5 text-white ring-1 ring-white/20" style={{ left: `${Math.min(96, Math.max(4, pct))}%` }}>{formatClock(shownT)}</span>}
                <input type="range" min={0} max={seekMax} step={1} value={Math.round(shownT * 10)} aria-valuetext={seekText} onChange={seek} onPointerDown={() => scrubber.begin()} onPointerUp={() => scrubber.end()} onPointerCancel={() => scrubber.end()} onBlur={() => scrubber.end()} disabled={noDuration} aria-label="Seek"
                  className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default" />
                <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded peer-focus-visible:ring-2 peer-focus-visible:ring-[#E06D3B]" />
              </div>
            </div>
          ) : (
            <div data-testid="live-strip" className="flex h-8 items-center justify-center rounded-lg border border-[#f3c15a]/40 font-mono text-xs font-bold tracking-widest text-[#f3c15a]">
              <span data-testid="player-time">{live ? "LIVE ●" : clockLabel}</span>
            </div>
          )}
        </div>
        {/* right: transport + volume, then the mode's own row, then meters */}
        <div className="flex min-w-0 flex-col justify-center gap-2">
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 @3xl:justify-between">
            <div className="flex items-center gap-2">
              <button type="button" className={key} onClick={stepPrev} disabled={!stepPrev} aria-label={prevLabel} title={prevLabel}><SkipBack className="h-5 w-5" /></button>
              <button type="button" data-testid="deck-play" className={`inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#E06D3B] text-black transition hover:brightness-110 ${focusRing} focus-visible:ring-offset-2 focus-visible:ring-offset-black`} onClick={p.onTogglePlay} aria-label={p.isPlaying ? "Pause" : "Play"} title="Play/Pause (Space)">
                {p.isPlaying ? <Pause className="h-6 w-6" /> : <Play className="h-6 w-6" />}
              </button>
              <button type="button" className={key} onClick={stepNext} disabled={!stepNext} aria-label={nextLabel} title={nextLabel}><SkipForward className="h-5 w-5" /></button>
              {p.onToggleRepeat && !isRadio && (
                <button type="button" className={`${key} ${p.repeatOne ? latched : ""}`} onClick={p.onToggleRepeat} aria-pressed={p.repeatOne} aria-label={p.repeatOne ? "Repeat this track: on" : "Repeat this track: off"} title="Repeat this track"><Repeat1 className="h-4 w-4" /></button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="mute-button"
                data-muted={p.isMuted ? "true" : "false"}
                className={`${key} relative ${
                  p.isMuted
                    ? "mute-indicator-ring text-red-100 bg-red-950/50"
                    : ""
                }`}
                onClick={p.onToggleMute}
                aria-label={p.isMuted ? "Muted — click to unmute" : "Unmuted — click to mute"}
                aria-pressed={p.isMuted}
                title={p.isMuted ? "Muted — click to unmute (M)" : "Mute (M)"}
              >
                {p.isMuted ? <VolumeX className="h-5 w-5 text-red-400" /> : <Volume2 className="h-5 w-5" />}
                <span className="sr-only">{p.isMuted ? "Muted" : "Unmuted"}</span>
              </button>
              <input type="range" min={0} max={DIAL_MAX} step={DIAL_SLIDER_STEP} value={dialFromGain(p.isMuted ? 0 : p.volume)} aria-valuetext={dialText(p.isMuted ? 0 : p.volume)} onChange={(e) => p.onVolume(gainFromDial(Number(e.target.value)))} aria-label="Volume"
                className={`h-11 w-28 cursor-pointer accent-[#E06D3B] ${focusRing} ${IOS_VOLUME_LOCKED ? "hidden" : ""}`} data-testid="player-volume-slider" />
            </div>
          </div>
          {showSeek && (
            <div data-testid="skip-row" role="group" aria-label="Skip and speed" className="flex flex-wrap items-center justify-center gap-2 @3xl:justify-start">
              <button type="button" data-testid={`skip-back-${DOCK_SKIP_BACK_SECONDS}`} className={key} onClick={() => skip(-DOCK_SKIP_BACK_SECONDS)} disabled={noDuration} aria-label={skipAriaLabel(-DOCK_SKIP_BACK_SECONDS)} title={skipAriaLabel(-DOCK_SKIP_BACK_SECONDS)}><Rewind className="h-3.5 w-3.5" aria-hidden="true" />{skipLabel(-DOCK_SKIP_BACK_SECONDS)}</button>
              <button type="button" data-testid={`skip-fwd-${DOCK_SKIP_FORWARD_SECONDS}`} className={key} onClick={() => skip(DOCK_SKIP_FORWARD_SECONDS)} disabled={noDuration} aria-label={skipAriaLabel(DOCK_SKIP_FORWARD_SECONDS)} title={skipAriaLabel(DOCK_SKIP_FORWARD_SECONDS)}><FastForward className="h-3.5 w-3.5" aria-hidden="true" />{skipLabel(DOCK_SKIP_FORWARD_SECONDS)}</button>
              {isPodcast && <button type="button" data-testid="speed-toggle" className={`${key} ${speed !== 1 ? latched : ""}`} onClick={cycleSpeed} aria-label={`Playback speed ${speed}x. Change speed`} title="Playback speed">{speed.toFixed(speed % 0.5 === 0 ? 1 : 2)}x</button>}
              {p.silenceSkip && p.silenceSkip.state !== "hidden" && (
                <button type="button" data-testid="silence-skip-toggle" aria-pressed={p.silenceSkip.state === "on"} disabled={p.silenceSkip.state === "unreadable"} onClick={p.silenceSkip.toggle}
                  title={p.silenceSkip.state === "unreadable" ? "This show's audio can't be read by the browser, so silence can't be detected" : "Plays pauses longer than half a second at 4× speed. Captions and resume position stay in step."}
                  className={`${key} ${p.silenceSkip.state === "on" ? latched : ""}`}>
                  {p.silenceSkip.state === "unreadable" ? "Skip silence: unavailable for this show" : p.silenceSkip.state === "on" ? `Skip silence: on${p.silenceSkip.savedSec > 0 ? ` · saved ${formatClock(p.silenceSkip.savedSec)}` : ""}` : "Skip silence: off"}
                </button>
              )}
              <span data-testid="skip-flash" role="status" aria-live="polite" className={`min-w-[9.5rem] font-mono text-[11px] tabular-nums text-[#f3c15a] ${skipFlash ? "opacity-100" : "opacity-0"}`}>{skipFlash ? skipFlash.text : " "}</span>
            </div>
          )}
          {isRadio && (
            <div data-testid="deck-presets" role="group" aria-label="Station presets" className="grid grid-cols-2 gap-2 @md:grid-cols-4">
              {([1, 2, 3, 4] as const).map((slot) => {
                const preset = presets[slot];
                const on = Boolean(preset) && preset?.title === p.title;
                return (
                  <button key={slot} type="button" data-testid={`deck-preset-${slot}`} className={`${key} min-w-0 ${on ? latched : ""}`} disabled={!preset} aria-pressed={on} title={preset?.title ?? `Preset ${slot} is empty`} onClick={() => requestRadioTune({ slot })}>
                    <span className="text-[#E06D3B]" aria-hidden="true">{slot}</span><span className="truncate">{preset?.title ?? "Empty"}</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex items-center justify-center gap-2 @3xl:justify-end">
            <button type="button" data-testid="analyzer-pill" data-state={p.analyzerState} onClick={p.onToggleDiagnostics} disabled={!p.onToggleDiagnostics}
              aria-label={PILL[p.analyzerState].label}
              className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs text-neutral-400 ${focusRing}`}>
              <span className={`h-2 w-2 rounded-full ${p.analyzerState === "active" ? "bg-[#f3c15a]" : "border border-neutral-600"}`} />
              <span className="whitespace-nowrap">{PILL[p.analyzerState].label}</span>
              {p.onToggleDiagnostics && <ChevronDown className={`h-3.5 w-3.5 transition-transform ${p.diagnosticsOpen ? "rotate-180" : ""}`} />}
            </button>
            <button type="button" disabled={p.visualizerLockedOn} className={`${key} ${visualizerPressed ? latched : ""}`} onClick={p.onToggleVisualizer} aria-pressed={visualizerPressed}
              aria-label={visualizerLabel} title={visualizerLabel}><AudioLines className="h-4 w-4" /></button>
          </div>
        </div>
      </div>
      {showSeek && adSkip.active && <AdSkipPanel view={adSkip.view} onAccept={adSkip.accept} onDismiss={adSkip.dismiss} onMode={adSkip.setMode} />}
    </div>
  );

  const archiveMusicPanels = p.archiveMusicMode ? (
    <div
      data-testid="archive-music-panels"
      className="grid shrink-0 grid-cols-1 items-stretch gap-3 bg-black p-3 sm:p-4 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,1.2fr)_minmax(0,1fr)]"
    >
      <section data-testid="archive-music-recently-played" aria-labelledby="archive-music-recent-heading" className="min-w-0 rounded-2xl border border-white/10 bg-[#0D0E12] p-4 shadow-lg shadow-black/30">
        <h2 id="archive-music-recent-heading" className="mb-3 text-xs font-bold uppercase tracking-[0.16em] text-[#f3c15a]">Recently Played</h2>
        {p.archiveMusicRecentlyPlayed?.length ? (
          <FixedQueueViewport label="Recently played, scrollable" className="ajn-queue-scroll--rows-3" testId="archive-music-recent-list">
            {p.archiveMusicRecentlyPlayed.slice(0, 20).map((item) => {
              const row = archiveRowPresentation(item);
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    data-testid="archive-music-recent-item"
                    title={row.rawFilename}
                    aria-label={`Resume ${row.title}${row.artist ? ` by ${row.artist}` : ""}`}
                    onClick={() => p.onResumeRecentlyPlayed?.(item)}
                    className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left text-slate-100 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3c15a]"
                  >
                    <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E06D3B]/40 bg-black text-[#f3c15a]">♪</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{row.title}</span>
                      <span className="block truncate text-xs text-slate-300">{row.artist || "Library"}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </FixedQueueViewport>
        ) : (
          <p className="ajn-queue-empty ajn-queue-scroll--rows-3 text-sm text-slate-300">No recent music yet.</p>
        )}
      </section>

      <section data-testid="archive-music-now-playing" aria-labelledby="archive-music-now-heading" aria-label={`Now playing ${p.archiveMusicTitle || "track"}${p.archiveMusicArtist ? ` by ${p.archiveMusicArtist}` : ""}`} title={p.archiveMusicRawFilename || undefined} className="min-w-0 rounded-2xl border border-[#E06D3B]/60 bg-[#0D0E12] p-4 shadow-[0_0_30px_rgba(224,109,59,0.10)]">
        <h2 id="archive-music-now-heading" className="mb-3 text-xs font-bold uppercase tracking-[0.16em] text-[#f3c15a]">Now Playing</h2>
        <div data-testid="audio-controls" className="space-y-3">
          <div className="flex min-h-11 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center justify-center gap-2 sm:gap-3">
              <button type="button" className={`${btn} !h-11 !w-11`} onClick={p.onPrev} disabled={!p.onPrev} aria-label="Previous track" title="Previous track">
                <SkipBack className="h-5 w-5" />
              </button>
              <button type="button" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#E06D3B] text-black transition hover:bg-[#f08350] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" onClick={p.onTogglePlay} aria-label={p.isPlaying ? "Pause" : "Play"} title={p.isPlaying ? "Pause" : "Play"}>
                {p.isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
              </button>
              <button type="button" className={`${btn} !h-11 !w-11`} onClick={p.onNext} disabled={!p.onNext} aria-label="Next track" title="Next track">
                <SkipForward className="h-5 w-5" />
              </button>
            </div>
            <div className="flex min-h-11 shrink-0 items-center gap-1">
              <button
                type="button"
                data-testid="mute-button"
                data-muted={p.isMuted ? "true" : "false"}
                aria-label={p.isMuted ? "Muted — click to unmute" : "Unmuted — click to mute"}
                aria-pressed={p.isMuted}
                onClick={p.onToggleMute}
                className={`${btn} !h-11 !w-11 ${p.isMuted ? "mute-indicator-ring bg-red-950/50 text-red-300" : "text-slate-100"}`}
              >
                {p.isMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
                <span className="sr-only">{p.isMuted ? "Muted" : "Unmuted"}</span>
              </button>
              <input
                type="range"
                min={0}
                max={DIAL_MAX}
                step={DIAL_SLIDER_STEP}
                value={dialFromGain(p.isMuted ? 0 : p.volume)}
                aria-valuetext={dialText(p.isMuted ? 0 : p.volume)}
                onChange={(event) => p.onVolume(gainFromDial(Number(event.target.value)))}
                aria-label="Volume"
                className="h-11 w-16 cursor-pointer accent-[#E06D3B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3c15a] sm:w-24"
              />
            </div>
          </div>

          <div className="flex min-h-10 items-center gap-2 font-mono text-xs tabular-nums text-slate-200">
            <span data-testid="player-time" className="shrink-0">{clockLabel}</span>
            <div className="relative h-11 min-w-0 flex-1">
              <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-white/15">
                <div className="absolute inset-y-0 left-0 bg-slate-400/80" style={{ width: `${bufPct}%` }} />
                <div className="absolute inset-y-0 left-0 rounded-full bg-[#E06D3B]" style={{ width: `${pct}%` }} />
              </div>
              <input
                type="range"
                min={0}
                max={1000}
                step={1}
                value={Math.round(pct * 10)}
                onChange={seek}
                disabled={noDuration}
                aria-label="Seek"
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
              />
            </div>
          </div>

          <div className="flex min-h-11 items-center justify-between gap-3 border-t border-white/10 pt-2">
            {p.onToggleFavorite && (
              <button
                type="button"
                data-testid="player-heart"
                aria-pressed={Boolean(p.isFavorite)}
                aria-label={p.isFavorite ? "Remove current track from favorites" : "Add current track to favorites"}
                title={p.isFavorite ? "Remove from Favorites" : "Add to Favorites"}
                onClick={p.onToggleFavorite}
                className={`flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3c15a] ${p.isFavorite ? "text-rose-300" : "text-slate-100 hover:bg-white/10"}`}
              >
                <Heart className={`h-4 w-4 ${p.isFavorite ? "fill-rose-400 text-rose-400" : ""}`} aria-hidden="true" />
                {p.isFavorite ? "Favorited" : "Favorite"}
              </button>
            )}
          </div>
          <p data-testid="player-status" className="sr-only" aria-live="polite">{p.statusText}</p>
        </div>
      </section>

      <section data-testid="archive-music-up-next" aria-labelledby="archive-music-up-next-heading" className="min-w-0 rounded-2xl border border-white/10 bg-[#0D0E12] p-4 shadow-lg shadow-black/30">
        <h2 id="archive-music-up-next-heading" className="mb-3 text-xs font-bold uppercase tracking-[0.16em] text-[#f3c15a]">Up Next</h2>
        {p.archiveMusicUpcoming?.length ? (
          <FixedQueueViewport as="ol" label="Up next, scrollable" className="ajn-queue-scroll--rows-3" testId="archive-music-up-next-list">
            {p.archiveMusicUpcoming.slice(0, 20).map((program, index) => {
              const row = archiveRowPresentation(program);
              return (
                <li key={`${program.id}-${index}`}>
                  <button
                    type="button"
                    data-testid="archive-music-up-next-item"
                    title={row.rawFilename}
                    aria-label={`Play next: ${row.title}${row.artist ? ` by ${row.artist}` : ""}`}
                    onClick={() => p.onSelectUpcoming?.(program)}
                    className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left text-slate-100 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3c15a]"
                  >
                    <span aria-hidden="true" className="w-5 shrink-0 text-center font-mono text-xs text-[#f3c15a]">{String(index + 1).padStart(2, "0")}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{row.title}</span>
                      <span className="block truncate text-xs text-slate-300">{row.artist || "Library"}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </FixedQueueViewport>
        ) : (
          <p className="ajn-queue-empty ajn-queue-scroll--rows-3 text-sm text-slate-300">Upcoming tracks unavailable.</p>
        )}
      </section>
    </div>
  ) : null;

  return (
    <>
      {p.isVideo && (
        <div
          data-testid="player-hud"
          className={`pointer-events-none absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/85 via-black/40 to-transparent p-3 sm:p-4 ${fade}`}
        >
          <div className="min-w-0">
            {p.channelName && <div className="truncate font-mono text-[10px] uppercase tracking-widest text-sky-300 sm:text-xs">{p.channelName}</div>}
            {hasMeta && p.title && <div className="truncate text-sm font-semibold text-white sm:text-lg">{p.title}</div>}
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-neutral-300 sm:text-xs">
              {live && <span className="rounded bg-red-600 px-1.5 py-0.5 font-bold tracking-wide text-white">LIVE</span>}
              {p.subtitle && <span className="truncate">{p.subtitle}</span>}
              <span data-testid="player-status">{p.statusText}</span>
            </div>
          </div>
        </div>
      )}
      {p.isVideo ? transport : p.archiveMusicMode ? archiveMusicPanels : audioBar}
    </>
  );
}
