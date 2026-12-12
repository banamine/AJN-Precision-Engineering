/* Drives the On Air state machine (engine.js) with REAL audio: two <audio> decks, real load/ended/error events, real clock.
 * The engine decides (what plays, when to blend, what the deck volumes are); this hook only does what the engine says and reports what
 * the audio elements really did. Readiness of the standby deck is the element's real readyState, never the engine's simulated load timer. */
import { loadOnAirMaster, saveOnAirMaster, clampMaster, deckOutput, AUTO_LEVEL } from './onAirVolume';
/** Same level morning to night (the old late-night trim made evenings quieter). Talk starts at its remembered level instead of rising into it. */
const EVEN_LEVEL_ALL_DAY = true;
import { defaultLevelDb, LevelEstimator, MIN_TRIM, MUSIC_CREEP_DB_PER_SEC, MUSIC_SLEW_DB_PER_SEC, MUSIC_START_BELOW_DB, isMusicKey, musicCreepNext, musicTrimNext, levelKey, outputDb, relativeTrim, rmsDb, slewTrim, trimFor } from './loudness';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AJN_PLAYOUT as E } from './engine.js';
import { DEFAULT_PARAMS, LIVE_STATIONS, segmentIndexAt, type MusicSource, type OnAirParams, type Segment } from './runOfShow';
import { bridgeSrc } from '../utils/mediaRoute';
import { toPlayableSrc } from '../utils/playableSrc';
import type { LibTrack } from './libraryTracks';
import { pickBlockTracks } from './libraryTracks';
import { daypartForHour, daypartTrim, equalPowerLevel } from './dayparts';
import { denverParts } from '../utils/listenDayparts';
import type { LibAlbum } from './libraryTracks';
import type { MeterState } from './OnAirSpectrum';
import { MusicFailover } from './musicFailover';
import { newGapState, gapStep, endedTooEarly, FILL_MIN_LEFT_SEC, type GapState } from './gapGuard';
import { TRACK_MIX_MS, mixedLengthsMs, trackMixDecision, trackMixGains } from './trackMix';

export type DeckId = 'A' | 'B';
export interface DeckState { id: DeckId; role: string; source: string; volume: number; ceiling: number; readyState: number; readyAtMs: number | null; playing: boolean; loadedItem: string | null; unlocked: boolean }
export interface Machine {
  state: 'IDLE' | 'PLAYING' | 'PREBUFFERING' | 'CROSSFADING' | 'FAILOVER' | 'RETRYING';
  segmentId: string; transitions: number; gateUnlocked: boolean; activeDeck: DeckId; decks: Record<DeckId, DeckState>;
  musicSource: MusicSource; blockSourceOverride: MusicSource | null; fadeKind: string | null;
  /** When the current fade began (engine.js sets and reads it); null when no fade is running. */
  fadeStartMs: number | null;
  activeSegment: Segment | null; nextSegment: Segment | null; afterNextSegment: Segment | null; pendingSegment: Segment | null; pendingSegmentId: string | null;
  skipLoadStarted: boolean; standbyNotReadyBanner: boolean; musicUnavailableBanner: boolean; musicUnavailableUntilMs: number | null;
  slateOverlayUntilMs: number | null; musicExitMs: number | null; musicExitReason: string | null; lastMeasuredGapMs: number;
  libraryUnreachable: boolean; feedStale: boolean; volumeMode: 'crossfade' | 'hard-cut'; trackLengthsMs: number[] | null;
  retryCount: number; songChangeTimesMs: number[]; params: OnAirParams | null; metadataReady: boolean; pendingSeekSec: number | null; podcastSkipWaiting: boolean;
}
interface EngineAction { type: string; deck?: DeckId; ops?: string[]; targetId?: string | null; nextSegmentId?: string | null; seekToSec?: number; message?: string; eventType?: string; attempt?: number; max?: number }
interface TickOut { machine: Machine; runOfShow: Segment[]; actions: EngineAction[] }
interface LogEntry { at: string; nowMs: number; state: string; segmentId: string; msg: string; detail: string | null }

type CaptureEl = HTMLMediaElement & { captureStream?: () => MediaStream; mozCaptureStream?: () => MediaStream };
import { musicSilenceVerdict } from './musicSilence';
import { deadAirStep, newDeadAirState, DEAD_AIR_DB, DEAD_AIR_TAIL_SEC, type DeadAirState } from './deadAir';
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAABErAAABAAgAZGF0YQAAAAA=';
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const LEVELS_KEY = 'ajn-onair-levels-v1';
const loadLevels = (): Record<string, number> => { try { const o = JSON.parse(localStorage.getItem(LEVELS_KEY) ?? '{}') as Record<string, unknown>; const out: Record<string, number> = {}; for (const [k, v] of Object.entries(o)) if (typeof v === 'number' && Number.isFinite(v)) out[k] = v; return out; } catch { return {}; } };
const saveLevels = (o: Record<string, number>): void => { try { localStorage.setItem(LEVELS_KEY, JSON.stringify(o)); } catch { /* storage blocked: levels are simply relearned */ } };
interface LevelState { key: string | null; seg: string | null; settled: boolean; measured: boolean; applied: number; target: number | null; est: LevelEstimator; at: number }
const newLevel = (): LevelState => ({ key: null, seg: null, settled: false, measured: false, applied: 1, target: null, est: new LevelEstimator(), at: 0 });

interface DeckMeta { segmentId: string | null; kind: 'podcast' | 'live' | 'library' | null; tracks: LibTrack[]; trackIdx: number; mutedUntilAudible: boolean; pendingSeek: number | null; loadedAtMs: number; planned: boolean; station: string | null; backup: boolean }
const emptyMeta = (): DeckMeta => ({ segmentId: null, kind: null, tracks: [], trackIdx: 0, mutedUntilAudible: false, pendingSeek: null, loadedAtMs: 0, planned: false, station: null, backup: false });

export interface DeckLevels { now: { gain: number | null; target: number | null }; next: { gain: number | null; target: number | null } }
export interface NowTrack { title: string; artist: string }
export interface OnAirPlayout {
  machine: Machine; ros: Segment[]; nowMs: number; logRing: LogEntry[]; started: boolean; blockTrack: NowTrack | null; blockTracks: LibTrack[];
  startError: string | null; activeVideo: () => HTMLMediaElement | null; analyser: AnalyserNode | null; meterState: MeterState; start: () => void; stop: () => void; notifySongChange: () => void; notifyFeedStale: () => void; deadSince: number | null; levels: DeckLevels; master: number; setMaster: (gain: number) => void; canSkipPodcast: boolean; skipPodcast: () => boolean; seekBy: (sec: number) => boolean; replaceFromNextBlock: (build: (afterMs: number) => Segment[]) => boolean; extendRunOfShow: (build: (ros: Segment[], activeId: string | null) => Segment[] | null) => boolean;
  /** Planner mode: plain-words state of the library music (null while it is fine). Shown as a badge; never claims Library music while a backup plays. */
  musicBackup: { message: string; station: string | null } | null;
}

export function useOnAirPlayout(opts: { ros: Segment[]; albums: LibAlbum[] | null; albumsFailed: boolean; params?: OnAirParams; onStart?: () => void }): OnAirPlayout {
  const params = opts.params ?? DEFAULT_PARAMS;
  const rosRef = useRef<Segment[]>(opts.ros);
  const albumsRef = useRef<LibAlbum[] | null>(opts.albums);
  const machineRef = useRef<Machine | null>(null);
  const logRef = useRef<LogEntry[]>([]);
  const eventsRef = useRef<Array<Record<string, unknown>>>([]);
  const decksRef = useRef<{ A: HTMLMediaElement; B: HTMLMediaElement } | null>(null);
  // Song-to-song mixing: each deck has a spare element. The next song loads on the spare, then the two are blended and the deck points at the spare.
  const mkRef = useRef<((id: DeckId) => HTMLMediaElement) | null>(null);
  const spareRef = useRef<Record<DeckId, HTMLMediaElement | null>>({ A: null, B: null });
  const prepRef = useRef<{ deck: DeckId; idx: number } | null>(null);
  const mixRef = useRef<{ deck: DeckId; from: HTMLMediaElement; to: HTMLMediaElement; startMs: number } | null>(null);
  const metaRef = useRef<Record<DeckId, DeckMeta>>({ A: emptyMeta(), B: emptyMeta() });
  const ctxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const tapRef = useRef<{ deck: DeckId; node: MediaStreamAudioSourceNode; src: string } | null>(null);
  const levelRef = useRef<Record<DeckId, LevelState>>({ A: newLevel(), B: newLevel() });
  const levelMemRef = useRef<Record<string, number>>(loadLevels());
  const masterRef = useRef<number>(loadOnAirMaster());
  const failoverRef = useRef(new MusicFailover(Object.keys(LIVE_STATIONS)));
  const stopSentRef = useRef<string | null>(null);
  /** What the last podcast sounded like to the listener (dBFS RMS after trim). The next music block is matched to it. */
  const podcastOutDbRef = useRef<number | null>(null);
  const levelSavedAtRef = useRef(0);
  const levelBufRef = useRef<Float32Array | null>(null);
  const levelMeasuredAtRef = useRef(0);
  const corsRetriedRef = useRef<Record<DeckId, boolean>>({ A: false, B: false });
  const attemptRef = useRef<{ deck: DeckId; src: string; at: number } | null>(null);
  const [meterState, setMeterState] = useState<MeterState>('idle');
  const stallRef = useRef<number | null>(null);
  /** Silence watchdog state for the planned Library song on the active deck (see musicSilence.ts). */
  /** Dead-air detector state for the podcast on the active deck (see deadAir.ts) and the segment it already ended early. */
  /** Not-advancing watchdog for the podcast on the active deck: currentTime must keep moving (see musicSilence.ts). */
  const podQuietRef = useRef<{ src: string; lastTime: number; lastAdvanceMs: number; kicked: boolean } | null>(null);
  const deadAirRef = useRef<DeadAirState | null>(null);
  /** Never-silent guard for music blocks (gapGuard.ts) and the fill helper's hooks. */
  const gapRef = useRef<GapState>(newGapState());
  const gapTimeRef = useRef<{ key: string; lastTime: number; lastAdvanceMs: number } | null>(null);
  const fillSeqRef = useRef(0);
  const fillRef = useRef<(id: DeckId, why: string, forceLive: boolean) => boolean>(() => false);
  const deadAirSentRef = useRef<string | null>(null);
  const quietRef = useRef<{ src: string; lastTime: number; lastAdvanceMs: number; kicked: boolean } | null>(null);
  const timerRef = useRef<number | null>(null);
  const [, setFrame] = useState(0);
  const [started, setStarted] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  albumsRef.current = opts.albums;

  const blockTracksFor = useCallback((seg: Segment): LibTrack[] => (albumsRef.current ? pickBlockTracks(albumsRef.current, seg.id, params) : []), [params]);

  const pushLog = useCallback((nowMs: number, msg: string, detail?: string | null) => {
    const m = machineRef.current;
    logRef.current = E.ringPush(logRef.current, { at: E.formatDenverHMS(nowMs), nowMs, state: m ? m.state : 'IDLE', segmentId: m ? m.segmentId : '', msg, detail: detail ?? null }, 500);
  }, []);

  const makeMachine = useCallback((ros: Segment[], idx: number, unlocked: boolean, libraryUnreachable: boolean, volumeMode: 'crossfade' | 'hard-cut'): Machine => {
    const seg = ros[idx], nxt = ros[idx + 1] ?? ros[0], aft = ros[idx + 2] ?? ros[0];
    const srcOf = (s: Segment): string => (s.type === 'music' ? params.musicSource : 'podcast');
    const ceilA = E.ceilingFor(srcOf(seg), params), ceilB = E.ceilingFor(srcOf(nxt), params);
    const m = {
      state: unlocked ? 'PLAYING' : 'IDLE', segmentId: seg.id, transitions: 0, gateUnlocked: unlocked, activeDeck: 'A',
      decks: {
        A: { id: 'A', role: 'on-air', source: srcOf(seg), volume: unlocked ? ceilA : 0, ceiling: ceilA, readyState: unlocked ? 4 : 0, readyAtMs: null, playing: unlocked, loadedItem: seg.name, unlocked },
        B: { id: 'B', role: 'standby', source: srcOf(nxt), volume: 0, ceiling: ceilB, readyState: 0, readyAtMs: null, playing: false, loadedItem: nxt.name, unlocked },
      },
      musicSource: params.musicSource, blockSourceOverride: null, fadeStartMs: null, fadeDurMs: 0, fadeStartInFrac: 0, fadeKind: null,
      activeSegment: seg, nextSegment: nxt, afterNextSegment: aft, params, feedStale: false, libraryUnreachable, volumeMode, metadataReady: true,
      standbyNotReadyBanner: false, musicUnavailableBanner: false, musicUnavailableUntilMs: null, slateOverlayUntilMs: null, musicExitMs: null, musicExitReason: null,
      songChangeTimesMs: [], trackLengthsMs: null, retryCount: 0, nextRetryAtMs: null,
    } as unknown as Machine;
    return m;
  }, [params]);

  // One analyser per page. Created on the Start click; also created later if a hot-swapped build or a lost context left it missing (the page has had a click by then, so the browser lets it run).
  const ensureMeter = useCallback((): boolean => {
    if (ctxRef.current && analyserRef.current) return true;
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) { setMeterState('unavailable'); pushLog(Date.now(), 'meter: this browser has no Web Audio'); return false; }
      const ctx = new Ctor(); const an = ctx.createAnalyser(); an.fftSize = 256; an.smoothingTimeConstant = 0.78;
      ctxRef.current = ctx; analyserRef.current = an; return true;
    } catch (e) { setMeterState('unavailable'); pushLog(Date.now(), `meter: could not start (${e instanceof Error ? e.message : String(e)})`); return false; }
  }, [pushLog]);

  // Meter tap: captureStream() reads the deck's output without re-routing playback, so a source the browser cannot read stays audible and the meter simply says so.
  const attachMeter = useCallback((id: DeckId): void => {
    const ctx = ctxRef.current, an = analyserRef.current, el = decksRef.current?.[id] as CaptureEl | undefined;
    if (!ctx || !an || !el) return;
    if (tapRef.current) { try { tapRef.current.node.disconnect(); } catch { /* already gone */ } tapRef.current = null; }
    const cap = el.captureStream ?? el.mozCaptureStream;
    attemptRef.current = { deck: id, src: el.currentSrc, at: Date.now() };
    if (!cap) { setMeterState('unavailable'); pushLog(Date.now(), `meter: deck ${id} cannot be read by this browser (no captureStream)`); return; }
    try {
      const st = cap.call(el);
      if (!st.getAudioTracks().length) { setMeterState('unavailable'); pushLog(Date.now(), `meter: deck ${id} gave no audio track to read`); return; }
      const node = ctx.createMediaStreamSource(st); node.connect(an);
      tapRef.current = { deck: id, node, src: el.currentSrc };
      setMeterState('reading'); pushLog(Date.now(), `meter: reading deck ${id}`); void ctx.resume().catch(() => undefined);
    } catch (e) { setMeterState('unavailable'); pushLog(Date.now(), `meter: deck ${id} could not be read (${e instanceof Error ? e.message : String(e)})`); }
  }, [pushLog]);

  const ensureDecks = useCallback((): { A: HTMLMediaElement; B: HTMLMediaElement } => {
    if (decksRef.current) return decksRef.current;
    const mk = (id: DeckId): HTMLMediaElement => {
      const el = document.createElement('video'); // a <video> plays audio-only files identically; the picture is mirrored to the page by DeckPicture (the element itself is never attached or moved)
      el.playsInline = true; el.setAttribute('playsinline', '');
      el.preload = 'auto';
      el.addEventListener('error', () => {
        const m = machineRef.current;
        if (!m || m.state === 'IDLE' || !el.getAttribute('src')) return;
        if (decksRef.current && decksRef.current[id] !== el && !(mixRef.current && mixRef.current.deck === id && mixRef.current.to === el)) return; // a spare or a song that is being blended out: not the deck's voice
        if (el.src === SILENT_WAV) return;
        // A music source that refuses CORS reading is retried once without it: it must still play, only the meter goes off.
        // Planner library blocks: one bad song is skipped; two in a row switch the rest of the block (and the next blocks, for a while) to a visible Live 109 backup.
        { const meta0 = metaRef.current[id];
          if (meta0.planned && meta0.kind === 'library' && m.activeDeck === id) {
            const left = m.musicExitMs !== null ? Math.max(0, (m.musicExitMs - Date.now()) / 1000) : 60;
            const act = failoverRef.current.trackFailed(Date.now(), left);
            if (act.action === 'skip-track') {
              pushLog(Date.now(), `library: ${act.reason}`);
              if (meta0.trackIdx + 1 < meta0.tracks.length) { meta0.trackIdx += 1; el.src = toPlayableSrc(meta0.tracks[meta0.trackIdx].src); el.load(); void el.play().catch(() => undefined); }
              else if (m.activeSegment?.type === 'music' && m.state === 'PLAYING' && endedTooEarly(m.musicExitMs === null ? null : m.musicExitMs - Date.now()) && fillRef.current(id, 'last song failed with time left', false)) { /* filled */ }
              else eventsRef.current.push({ type: 'ENDED' });
              return;
            }
            if (act.action === 'use-backup') {
              pushLog(Date.now(), `library: ${act.reason}, playing ${act.station} as backup`);
              meta0.kind = 'live'; meta0.backup = true; meta0.station = act.station; el.src = LIVE_STATIONS[act.station]?.url ?? LIVE_STATIONS['Classic Rock 109'].url; el.load(); void el.play().catch(() => undefined);
              return;
            }
            pushLog(Date.now(), `library: ${act.reason}`);
          } else if (meta0.backup && meta0.kind === 'live' && m.activeDeck === id) {
            const left = m.musicExitMs !== null ? Math.max(0, (m.musicExitMs - Date.now()) / 1000) : 60;
            const act = failoverRef.current.stationFailed(meta0.station ?? '', Date.now(), left);
            if (act.action === 'use-backup') { pushLog(Date.now(), `backup: ${act.reason}, trying ${act.station}`); meta0.station = act.station; el.src = LIVE_STATIONS[act.station]?.url ?? el.src; el.load(); void el.play().catch(() => undefined); return; }
            pushLog(Date.now(), `backup: ${act.reason}`);
          } }
        if (el.crossOrigin && el.readyState === 0 && !corsRetriedRef.current[id] && metaRef.current[id].kind !== 'podcast') {
          corsRetriedRef.current[id] = true; const src = el.getAttribute('src') ?? '';
          el.removeAttribute('crossorigin'); el.src = src; el.load(); void el.play().catch(() => undefined);
          pushLog(Date.now(), 'meter off for this source (it does not allow reading); playing without the meter');
          if (m.activeDeck === id) setMeterState('unavailable');
          return;
        }
        eventsRef.current.push({ type: 'ERROR', deck: m.activeDeck === id ? 'active' : 'standby' });
      });
      el.addEventListener('ended', () => {
        const m = machineRef.current;
        if (!m || m.state === 'IDLE' || m.activeDeck !== id) return;
        if (decksRef.current && decksRef.current[id] !== el) return; // the song that was blended out (or a spare) ending is not the deck ending
        const meta = metaRef.current[id];
        // A library music block plays several tracks back to back on the same deck. (When the next song was ready it was already blended in before this point; this is the fallback.)
        if (meta.kind === 'library' && meta.trackIdx + 1 < meta.tracks.length && m.activeSegment?.type === 'music' && m.musicExitMs !== null && Date.now() < m.musicExitMs - 3000) {
          meta.trackIdx += 1; prepRef.current = null; el.src = toPlayableSrc(meta.tracks[meta.trackIdx].src); el.load(); void el.play().catch(() => undefined);
          return;
        }
        // A block whose audio ran out long before its exit (a concert shorter than planned) is filled, never handed to a next show that is not loaded yet (that is what muted the deck).
        if (m.activeSegment?.type === 'music' && m.state === 'PLAYING' && endedTooEarly(m.musicExitMs === null ? null : m.musicExitMs - Date.now()) && fillRef.current(id, 'block audio ended early', false)) return;
        eventsRef.current.push({ type: 'ENDED' });
      });
      const clearStall = (): void => { stallRef.current = null; };
      el.addEventListener('playing', clearStall);
      el.addEventListener('playing', () => { const mt = metaRef.current[id]; if (mt.planned && mt.kind === 'library') failoverRef.current.trackStarted(); });
      el.addEventListener('playing', () => { const m = machineRef.current; if (m && m.state !== 'IDLE' && m.activeDeck === id) attachMeter(id); });
      el.addEventListener('timeupdate', clearStall);
      el.addEventListener('waiting', () => { const m = machineRef.current; if (m && m.activeDeck === id && stallRef.current === null) stallRef.current = Date.now(); });
      el.addEventListener('loadedmetadata', () => {
        const meta = metaRef.current[id];
        { const pl = meta.kind === 'library' && meta.planned ? meta.tracks[meta.trackIdx]?.durationMs : 0;
          if (pl && Number.isFinite(el.duration) && Math.abs(el.duration * 1000 - pl) / pl > 0.15) pushLog(Date.now(), `library: real length ${Math.round(el.duration)} s differs from the planned ${Math.round(pl / 1000)} s for "${meta.tracks[meta.trackIdx]?.title ?? ''}"`); }
        if (meta.pendingSeek !== null) { try { el.currentTime = meta.pendingSeek; } catch { /* not seekable yet */ } meta.pendingSeek = null; }
      });
      return el;
    };
    mkRef.current = mk;
    decksRef.current = { A: mk('A'), B: mk('B') };
    return decksRef.current;
  }, [attachMeter, pushLog]);

  const getSpare = useCallback((id: DeckId): HTMLMediaElement => {
    ensureDecks();
    if (!spareRef.current[id] && mkRef.current) spareRef.current[id] = mkRef.current(id);
    return spareRef.current[id] as HTMLMediaElement;
  }, [ensureDecks]);

  /** Empty a spare so it holds no song and downloads nothing. */
  const clearEl = (el: HTMLMediaElement | null): void => { if (!el) return; try { el.pause(); el.removeAttribute('src'); el.load(); } catch { /* element gone */ } };

  /** A pre-loaded next song is only valid for the deck and song it was prepared for: drop it when the deck changes job. */
  const dropPrep = useCallback((id: DeckId): void => {
    if (prepRef.current && prepRef.current.deck === id) { prepRef.current = null; clearEl(spareRef.current[id]); }
  }, []);

  /** End of a blend: the outgoing song is silent and stops; its element becomes the deck's spare. */
  const finishMix = useCallback((): void => {
    const mix = mixRef.current; if (!mix) return;
    mixRef.current = null;
    mix.from.volume = 0; clearEl(mix.from);
    spareRef.current[mix.deck] = mix.from;
  }, []);

  const loadSegmentOn = useCallback((deckId: DeckId, seg: Segment, source: MusicSource, ops: string[] | null): void => {
    if (mixRef.current && mixRef.current.deck === deckId) finishMix();
    dropPrep(deckId);
    const decks = ensureDecks(), el = decks[deckId], meta = metaRef.current[deckId];
    const m = machineRef.current;
    el.pause(); el.removeAttribute('src');
    corsRetriedRef.current[deckId] = false;
    if (seg.type === 'podcast') el.removeAttribute('crossorigin'); else el.crossOrigin = 'anonymous';
    meta.segmentId = seg.id; meta.tracks = []; meta.trackIdx = 0; meta.pendingSeek = null; meta.loadedAtMs = Date.now(); meta.mutedUntilAudible = false; meta.planned = false; meta.station = null; meta.backup = false;
    const eff: MusicSource = seg.plannedSource ?? source;
    if (seg.type === 'podcast') {
      meta.kind = 'podcast';
      el.src = bridgeSrc(seg.src, seg.programId) ?? seg.src ?? '';
      if (seg.startOffsetSec && seg.startOffsetSec > 0) meta.pendingSeek = seg.startOffsetSec; // a news clip window or a seeded start in a long file
    } else if (eff === 'Library' && seg.plannedTracks?.length && failoverRef.current.breakStarts(Date.now()).source === 'backup') {
      // The planner chose library songs, but the library was marked down a moment ago: play the visible backup station for this block.
      const bs = failoverRef.current.breakStarts(Date.now()) as { source: 'backup'; station: string };
      meta.kind = 'live'; meta.backup = true; meta.station = bs.station; meta.planned = true;
      el.src = LIVE_STATIONS[bs.station]?.url ?? LIVE_STATIONS['Classic Rock 109'].url;
      pushLog(Date.now(), `library is marked down: ${bs.station} plays as backup for this block`);
    } else if (eff === 'Library') {
      const tracks = seg.plannedTracks?.length ? seg.plannedTracks : blockTracksFor(seg);
      meta.kind = 'library'; meta.tracks = tracks; meta.planned = !!seg.plannedTracks?.length;
      if (!tracks.length) { if (m) { m.libraryUnreachable = true; } pushLog(Date.now(), 'library: no playable tracks for this block'); return; }
      if (m && seg.id === m.activeSegment?.id) m.trackLengthsMs = mixedLengthsMs(tracks.map((t) => t.durationMs));
      el.src = toPlayableSrc(tracks[0].src);
    } else {
      meta.kind = 'live'; meta.planned = !!seg.plannedSource; meta.backup = seg.plannerKind === 'backup'; meta.station = seg.musicStation;
      const st = LIVE_STATIONS[seg.musicStation ?? ''] ?? LIVE_STATIONS['Classic Rock 109'];
      el.src = st.url;
    }
    el.preload = 'auto';
    const list = ops ?? [];
    if (list.indexOf('playMutedAtVolume0') !== -1) { el.volume = 0; el.muted = true; meta.mutedUntilAudible = true; void el.play().catch(() => undefined); }
    el.load();
  }, [blockTracksFor, ensureDecks, pushLog, finishMix, dropPrep]);

  const teardown = useCallback((deckId: DeckId): void => {
    if (mixRef.current && mixRef.current.deck === deckId) finishMix();
    dropPrep(deckId);
    const el = ensureDecks()[deckId];
    for (const op of E.teardownOps(deckId) as string[]) {
      if (op === 'pause') el.pause();
      else if (op === 'removeAttribute:src') el.removeAttribute('src');
      else if (op === 'load') el.load();
    }
    metaRef.current[deckId] = emptyMeta();
  }, [ensureDecks, finishMix, dropPrep]);

  /** Fill the rest of an on-air music block with other Library songs (or the visible Live 109 backup) so it never goes quiet; undo an engine failover that muted the deck. */
  const fillBlock = useCallback((id: DeckId, why: string, forceLive: boolean): boolean => {
    const m = machineRef.current, el = decksRef.current?.[id]; if (!m || !el || m.activeDeck !== id) return false;
    const meta = metaRef.current[id], now = Date.now();
    const left = m.musicExitMs !== null ? (m.musicExitMs - now) / 1000 : 0;
    if (left < FILL_MIN_LEFT_SEC) return false;
    fillSeqRef.current += 1;
    const albums = albumsRef.current;
    const tracks: LibTrack[] = !forceLive && albums?.length && !m.libraryUnreachable && failoverRef.current.breakStarts(now).source !== 'backup'
      ? pickBlockTracks(albums, `fill-${meta.segmentId ?? 'x'}-${fillSeqRef.current}`, { musicMaxSec: Math.ceil(left) + 60 }) : [];
    el.muted = false; el.crossOrigin = 'anonymous';
    if (tracks.length) {
      meta.kind = 'library'; meta.tracks = tracks; meta.trackIdx = 0; meta.planned = true; meta.backup = false; meta.station = null; prepRef.current = null; quietRef.current = null;
      el.src = toPlayableSrc(tracks[0].src);
      pushLog(now, `FILL: ${why}; ${Math.round(left)} s left, playing ${tracks.length} other Library songs`);
    } else {
      meta.kind = 'live'; meta.backup = true; meta.planned = true; meta.station = 'Classic Rock 109'; meta.tracks = []; quietRef.current = null;
      el.src = LIVE_STATIONS['Classic Rock 109'].url;
      pushLog(now, `FILL: ${why}; ${Math.round(left)} s left, playing Live 109 as backup`);
    }
    el.load(); void el.play().catch(() => undefined);
    if (m.state === 'FAILOVER') {
      // Undo the engine's mute: the deck is on air again; the next show keeps loading on the standby deck and takes over at the normal exit.
      const d = m.decks[id]; d.playing = true; d.volume = d.ceiling; d.role = 'on-air';
      m.state = 'PLAYING'; m.standbyNotReadyBanner = false; m.podcastSkipWaiting = false; m.fadeStartMs = null; m.fadeKind = null; m.lastMeasuredGapMs = 0;
    }
    return true;
  }, [pushLog]);
  fillRef.current = fillBlock;

  const applyActions = useCallback((actions: EngineAction[], m: Machine, ros: Segment[], nowMs: number): void => {
    const decks = ensureDecks();
    const sbId: DeckId = m.activeDeck === 'A' ? 'B' : 'A';
    const find = (id: string | null | undefined): Segment | null => (id ? ros.find((s) => s.id === id) ?? null : null);
    for (const a of actions) {
      if (a.type === 'LOG') pushLog(nowMs, a.message ?? '', a.eventType ?? null);
      else if (a.type === 'PREBUFFER') {
        const target = find(a.targetId) ?? m.nextSegment;
        if (target) loadSegmentOn(a.deck ?? sbId, target, (m.blockSourceOverride ?? m.musicSource) as MusicSource, a.ops ?? []);
      } else if (a.type === 'FAILOVER_LIBRARY') {
        const target = m.pendingSegment ?? m.nextSegment;
        if (target) loadSegmentOn(sbId, target, 'Library', []);
      } else if (a.type === 'MUSIC_SKIPPED' || a.type === 'PODCAST_SKIP_NEXT') {
        const target = m.pendingSegment ?? find(a.nextSegmentId);
        if (target) loadSegmentOn(sbId, target, (m.blockSourceOverride ?? m.musicSource) as MusicSource, []);
      } else if (a.type === 'PODCAST_RETRY') {
        const el = decks[m.activeDeck], at = el.currentTime;
        const meta = metaRef.current[m.activeDeck];
        el.load(); meta.pendingSeek = at > 1 ? at : null; void el.play().catch(() => undefined);
      } else if (a.type === 'TEARDOWN') {
        if (a.deck) teardown(a.deck);
      } else if (a.type === 'SEEK') {
        const el = decks[m.activeDeck]; try { el.currentTime = a.seekToSec ?? 0; } catch { /* not seekable */ }
      }
    }
  }, [ensureDecks, loadSegmentOn, pushLog, teardown]);

  /** After every engine step: put the engine's volumes on the elements and report real readiness back to the engine. */
  const syncAudio = useCallback((m: Machine): void => {
    const decks = ensureDecks();
    const trimNow = EVEN_LEVEL_ALL_DAY ? 1 : daypartTrim(daypartForHour(denverParts(Date.now()).hour));
    (['A', 'B'] as DeckId[]).forEach((id) => {
      const el = decks[id], d = m.decks[id], meta = metaRef.current[id];
      // Build 19: same fade shape as the engine (volume / ceiling), but scaled to the source's learned level instead of a fixed per-kind ceiling.
      const lv = levelRef.current[id]; const key = levelKey(meta.kind, d.loadedItem); const nowT = Date.now();
      if (lv.key !== key || lv.seg !== meta.segmentId) { lv.key = key; lv.seg = meta.segmentId; lv.settled = false; lv.measured = false; lv.est = new LevelEstimator(); const mem = key ? (levelMemRef.current[key] ?? defaultLevelDb(key)) : undefined; const ref = podcastOutDbRef.current; lv.target = typeof mem === 'number' ? (isMusicKey(key) && ref !== null ? relativeTrim(mem, ref) : trimFor(mem)) : null; lv.applied = lv.target !== null ? (isMusicKey(key) ? Math.max(MIN_TRIM, lv.target * Math.pow(10, -MUSIC_START_BELOW_DB / 20)) : lv.target) : (lv.target ?? d.ceiling); lv.at = nowT; }
      if (lv.target !== null) {
        const dtS = Math.min(0.5, Math.max(0, (nowT - lv.at) / 1000));
        if (isMusicKey(lv.key)) {
          // Music rises and stays: after it has reached its measured level it is never turned down again within the block.
          lv.applied = musicTrimNext(lv.applied, lv.target, dtS, lv.settled);
          if (lv.measured && lv.applied === lv.target) lv.settled = true;
          if (lv.settled) lv.applied = musicCreepNext(lv.applied, dtS); // then keeps rising slowly to full level (the listener's own volume is the ceiling)
        } else {
          // Talk rises and stays too: starts under its level, settles once at the measured level, then is never turned down within the block.
          lv.applied = musicTrimNext(lv.applied, lv.target, dtS, lv.settled);
          if (lv.measured && lv.applied === lv.target) lv.settled = true;
        }
      }
      lv.at = nowT;
      // Build 20: equal-power crossfade shape + the daypart trim (late night sits lower). Both only ever lower the level; the engine's own timing is untouched.
      const shaped = d.ceiling > 0 ? equalPowerLevel(d.volume / d.ceiling) : 1;
      const learned = d.ceiling > 0 && lv.key ? lv.applied : d.ceiling > 0 ? d.ceiling : 1;
      const vol = AUTO_LEVEL ? clamp01((d.ceiling > 0 && lv.key ? shaped * lv.applied : d.ceiling > 0 ? shaped * d.ceiling : d.volume) * trimNow * masterRef.current) : deckOutput(d.ceiling > 0 ? shaped : d.volume, learned, trimNow, masterRef.current);
      // Song-to-song blend: the incoming song rises and the outgoing falls on the same equal-power curve, both under the deck's level.
      const mix = mixRef.current;
      if (mix && mix.deck === id) {
        const g = trackMixGains(Date.now() - mix.startMs);
        const vin = clamp01(vol * g.incoming), vout = clamp01(vol * g.outgoing);
        if (Math.abs(el.volume - vin) > 0.001) el.volume = vin;
        if (Math.abs(mix.from.volume - vout) > 0.001) mix.from.volume = vout;
      } else if (Math.abs(el.volume - vol) > 0.001) el.volume = vol;
      if (vol > 0 && meta.mutedUntilAudible) { el.muted = false; meta.mutedUntilAudible = false; }
      if (d.playing && el.paused && el.getAttribute('src')) void el.play().catch(() => undefined);
    });
    // Honest readiness: the standby deck is ready only when its real element can play through.
    const sbId: DeckId = m.activeDeck === 'A' ? 'B' : 'A';
    const sb = m.decks[sbId], sbEl = decks[sbId], sbMeta = metaRef.current[sbId];
    sb.readyAtMs = Infinity;
    if (sbMeta.segmentId && sbEl.getAttribute('src')) sb.readyState = sbEl.readyState >= 3 ? 4 : sbEl.readyState >= 1 ? 2 : 1;
    else if (sb.readyState >= 3) sb.readyState = 0;
    // The new on-air deck is real too: a standby that became active keeps its real readiness.
    m.decks[m.activeDeck].readyAtMs = null;
  }, [ensureDecks]);

  const runEngine = useCallback((event: Record<string, unknown> | undefined, nowMs: number): void => {
    const m0 = machineRef.current; if (!m0) return;
    const ev = event ? { ...event, segmentId: m0.segmentId } : undefined;
    const out = E.tickOnce(m0, rosRef.current, nowMs, ev) as unknown as TickOut;
    const prevActive = m0.segmentId;
    machineRef.current = out.machine; rosRef.current = out.runOfShow;
    applyActions(out.actions, out.machine, out.runOfShow, nowMs);
    const m = out.machine;
    // A new music block: tell the engine how long the block's real tracks are, so its exit plan lands on a track boundary.
    if (m.segmentId !== prevActive && m.activeSegment?.type === 'music') {
      const meta = metaRef.current[m.activeDeck];
      if (meta.kind === 'library' && meta.tracks.length) m.trackLengthsMs = mixedLengthsMs(meta.tracks.map((t) => t.durationMs));
      const mode = m.activeSegment.plannedSource ?? m.blockSourceOverride ?? m.musicSource;
      if (meta.kind !== 'library') m.trackLengthsMs = null;
      const ex = E.musicExitAtMs(m.activeSegment.startMs, E.paramsForSegment(m.activeSegment, m.params), m.songChangeTimesMs || [], m.feedStale, mode, m.trackLengthsMs);
      m.musicExitMs = ex.exitAtMs; m.musicExitReason = ex.reason;
    }
    syncAudio(m);
  }, [applyActions, syncAudio]);

  const step = useCallback((): void => {
    const nowMs = Date.now();
    const m = machineRef.current;
    if (!m || m.state === 'IDLE') { setFrame((n) => n + 1); return; }
    m.libraryUnreachable = m.libraryUnreachable || opts.albumsFailed;
    // Podcast stall watchdog: a podcast that has not played for watchdogSec is reported to the engine (3 retries, then skip).
    if (stallRef.current !== null && nowMs - stallRef.current > params.watchdogSec * 1000 && m.activeSegment?.type === 'podcast') {
      stallRef.current = null; eventsRef.current.push({ type: 'STALL', deck: 'active' });
    } else if (stallRef.current !== null && nowMs - stallRef.current > params.watchdogSec * 1000 && m.activeSegment?.type === 'music' && m.state === 'PLAYING') {
      // Live music that stays in "waiting" past the watchdog is a real failure: report it so the engine fails over to the Library (same path as a hard ERROR).
      stallRef.current = null; eventsRef.current.push({ type: 'ERROR', deck: 'active' });
    }
    // Silence watchdog for planned Library songs: the song must keep advancing. Nudge play() once, then report it as failed through the normal error path (skip, then Live 109 backup after two in a row).
    {
      const d = decksRef.current, id = m.activeDeck, el = d ? d[id] : null, meta = metaRef.current[id];
      const isSong = !!el && m.state === 'PLAYING' && m.activeSegment?.type === 'music' && meta.planned && meta.kind === 'library' && !!el.getAttribute('src') && el.src !== SILENT_WAV;
      if (!isSong || !el) { quietRef.current = null; }
      else {
        const key = el.currentSrc || el.src;
        if (!quietRef.current || quietRef.current.src !== key) quietRef.current = { src: key, lastTime: el.currentTime, lastAdvanceMs: nowMs, kicked: false };
        const q = quietRef.current;
        const verdict = musicSilenceVerdict({ expected: !document.hidden && !el.seeking, currentTime: el.currentTime, lastTime: q.lastTime, lastAdvanceMs: q.lastAdvanceMs, nowMs, kicked: q.kicked });
        if (Math.abs(el.currentTime - q.lastTime) > 0.05) { q.lastTime = el.currentTime; q.lastAdvanceMs = nowMs; q.kicked = false; }
        else if (verdict === 'kick') { q.kicked = true; pushLog(nowMs, `library: song silent for 4 s (paused=${el.paused}, readyState=${el.readyState}, network=${el.networkState}), nudging play()`); void el.play().catch(() => undefined); }
        else if (verdict === 'fail') { pushLog(nowMs, `library: song never started or stopped advancing (readyState=${el.readyState}, network=${el.networkState}, error=${el.error?.code ?? 'none'}), skipping it`); quietRef.current = null; el.dispatchEvent(new Event('error')); }
      }
    }
    // Not-advancing watchdog for podcasts: playback that is supposed to be running must keep moving. The "waiting" event above misses a freeze that raises no event.
    // Nudge play() after 4 s; after max(12 s, watchdogSec) report a STALL, which the engine retries (3 times) and then skips.
    {
      const id = m.activeDeck, el = decksRef.current?.[id];
      const isPod = !!el && m.state === 'PLAYING' && m.activeSegment?.type === 'podcast' && !!el.getAttribute('src') && el.src !== SILENT_WAV;
      if (!isPod || !el) { podQuietRef.current = null; }
      else {
        const key = el.currentSrc || el.src;
        if (!podQuietRef.current || podQuietRef.current.src !== key) podQuietRef.current = { src: key, lastTime: el.currentTime, lastAdvanceMs: nowMs, kicked: false };
        const q = podQuietRef.current;
        const expected = !document.hidden && !el.seeking && !el.ended && !(Number.isFinite(el.duration) && el.duration - el.currentTime < 1);
        if (!expected) q.lastAdvanceMs = nowMs;
        const verdict = musicSilenceVerdict({ expected, currentTime: el.currentTime, lastTime: q.lastTime, lastAdvanceMs: q.lastAdvanceMs, nowMs, kicked: q.kicked, failAfterMs: Math.max(12000, params.watchdogSec * 1000) });
        if (Math.abs(el.currentTime - q.lastTime) > 0.05) { q.lastTime = el.currentTime; q.lastAdvanceMs = nowMs; q.kicked = false; }
        else if (verdict === 'kick') { q.kicked = true; pushLog(nowMs, `podcast: not advancing for 4 s (paused=${el.paused}, readyState=${el.readyState}, network=${el.networkState}), nudging play()`); void el.play().catch(() => undefined); }
        else if (verdict === 'fail') { pushLog(nowMs, `podcast: stopped advancing (readyState=${el.readyState}, network=${el.networkState}, error=${el.error?.code ?? 'none'}), reporting a stall`); podQuietRef.current = null; stallRef.current = null; eventsRef.current.push({ type: 'STALL', deck: 'active' }); }
      }
    }
    // Never-silent guard: the on-air music deck must be playing, advancing and audible. Kick play(), then fill with other songs, then the Live 109 backup.
    {
      const id = m.activeDeck, el = decksRef.current?.[id], seg = m.activeSegment;
      const exitMs = m.musicExitMs ?? seg?.endMs ?? 0;
      const expected = !!el && seg?.type === 'music' && (m.state === 'PLAYING' || m.state === 'FAILOVER') && !document.hidden && !el.seeking && !!el.getAttribute('src') && el.src !== SILENT_WAV
        && exitMs - nowMs > 8000 && !!seg && nowMs - seg.startMs > 8000 && nowMs - metaRef.current[id].loadedAtMs > 3000;
      if (!expected || !el) { gapTimeRef.current = null; gapRef.current = newGapState(); }
      else {
        const key = el.currentSrc || el.src;
        if (!gapTimeRef.current || gapTimeRef.current.key !== key) gapTimeRef.current = { key, lastTime: el.currentTime, lastAdvanceMs: nowMs };
        const g = gapTimeRef.current;
        if (Math.abs(el.currentTime - g.lastTime) > 0.05) { g.lastTime = el.currentTime; g.lastAdvanceMs = nowMs; }
        const muted = m.state === 'FAILOVER' && m.decks[id].volume <= 0.001;
        const verdict = gapStep(gapRef.current, { expected, dead: muted || el.paused || el.ended || nowMs - g.lastAdvanceMs > 2500, failover: muted, nowMs });
        if (verdict === 'kick') { pushLog(nowMs, 'no sound for 3 s: nudging play()'); void el.play().catch(() => undefined); }
        else if (verdict === 'fill' || verdict === 'backup') { if (!fillBlock(id, verdict === 'backup' ? 'still silent after 20 s' : 'no sound', verdict === 'backup')) pushLog(nowMs, 'no sound, but too little of the block is left to fill'); }
      }
    }
    // The foreground deck changes at the end of a crossfade without a new "playing" event, and a deck may change source: (re)point the meter, at most once every 2 s per attempt.
    {
      if (!analyserRef.current) ensureMeter();
      const d = decksRef.current?.[m.activeDeck];
      if (analyserRef.current && d && !d.paused && d.readyState >= 3) {
        const a = attemptRef.current;
        if (!a || a.deck !== m.activeDeck || a.src !== d.currentSrc) { if (!a || nowMs - a.at > 2000) attachMeter(m.activeDeck); }
      }
    }
    // Build 19: measure the on-air deck's own level (the tap hears it before the element volume) and learn a per-source target.
    {
      const an = analyserRef.current, tap = tapRef.current, d = decksRef.current?.[m.activeDeck], lv = levelRef.current[m.activeDeck];
      if (an && tap && tap.deck === m.activeDeck && d && !d.paused && d.readyState >= 3 && ctxRef.current?.state === 'running' && lv.key) {
        const dt = Math.min(0.5, Math.max(0, (nowMs - levelMeasuredAtRef.current) / 1000));
        levelMeasuredAtRef.current = nowMs;
        if (dt > 0) {
          const buf = levelBufRef.current && levelBufRef.current.length === an.fftSize ? levelBufRef.current : (levelBufRef.current = new Float32Array(an.fftSize));
          an.getFloatTimeDomainData(buf); lv.est.add(rmsDb(buf), dt);
          const lvl = lv.est.get();
          if (lvl !== null) {
            if (lv.key?.startsWith('podcast:')) podcastOutDbRef.current = outputDb(lvl, lv.applied);
            lv.target = isMusicKey(lv.key) && podcastOutDbRef.current !== null ? relativeTrim(lvl, podcastOutDbRef.current) : trimFor(lvl); lv.measured = true;
            if (lv.est.heardSec >= 10 && nowMs - levelSavedAtRef.current > 10_000) { levelSavedAtRef.current = nowMs; const mem = levelMemRef.current[lv.key]; levelMemRef.current[lv.key] = typeof mem === 'number' ? 0.5 * mem + 0.5 * lvl : lvl; saveLevels(levelMemRef.current); }
          }
        }
      } else levelMeasuredAtRef.current = nowMs;
    }
    // Planner talk/clip with a stop point: end it there so the break (or next clip) starts on the planned second. Only when the next deck is ready, same rule as the listener skip.
    if (m.state === 'PLAYING' && m.activeSegment?.type === 'podcast' && typeof m.activeSegment.endOffsetSec === 'number' && stopSentRef.current !== m.segmentId) {
      const el = decksRef.current?.[m.activeDeck];
      const sbDeck = m.decks[m.activeDeck === 'A' ? 'B' : 'A'];
      if (el && !el.paused && el.currentTime >= m.activeSegment.endOffsetSec - 0.05 && (sbDeck.readyState >= 3 || el.currentTime >= m.activeSegment.endOffsetSec + 20)) { stopSentRef.current = m.segmentId; eventsRef.current.push({ type: 'ENDED' }); pushLog(nowMs, `planned stop at ${Math.round(m.activeSegment.endOffsetSec)} s`); }
    }
    // Dead air at the end of a podcast: the meter hears the deck before the element volume. When the tail of an episode (last 3 min) has been below the floor for 3 s and the
    // episode was heard at a normal level earlier, end it now instead of letting the file run out. Only with a live tap, so an unreadable source can never trigger it.
    {
      const id = m.activeDeck, el = decksRef.current?.[id], an = analyserRef.current, tap = tapRef.current;
      const onPodcast = !!el && m.state === 'PLAYING' && m.activeSegment?.type === 'podcast' && deadAirSentRef.current !== m.segmentId && el.src !== SILENT_WAV && !!el.getAttribute('src');
      if (!onPodcast || !el) { deadAirRef.current = null; }
      else {
        const key = `${m.segmentId}|${el.currentSrc || el.src}`;
        if (!deadAirRef.current || deadAirRef.current.key !== key) deadAirRef.current = newDeadAirState(key);
        const tapLive = !!an && !!tap && tap.deck === id && !el.paused && !el.seeking && el.readyState >= 3 && ctxRef.current?.state === 'running' && !document.hidden;
        let levelDb = 0;
        if (tapLive && an) {
          const buf = levelBufRef.current && levelBufRef.current.length === an.fftSize ? levelBufRef.current : (levelBufRef.current = new Float32Array(an.fftSize));
          an.getFloatTimeDomainData(buf); levelDb = rmsDb(buf);
        }
        const remaining = Number.isFinite(el.duration) && el.duration > 0 ? el.duration - el.currentTime : null;
        const sb = m.decks[id === 'A' ? 'B' : 'A'];
        if (deadAirStep(deadAirRef.current, { levelDb, nowMs, remainingSec: remaining, standbyReady: sb.readyState >= 3, tapLive }) === 'skip') {
          deadAirSentRef.current = m.segmentId; deadAirRef.current = null; eventsRef.current.push({ type: 'ENDED' });
          pushLog(nowMs, `dead air: below ${DEAD_AIR_DB} dBFS for 3 s with ${Math.round(remaining ?? 0)} s left (tail window ${DEAD_AIR_TAIL_SEC} s), ending the episode early`);
        }
      }
    }
    // Library music: blend each song into the next on the deck's spare element so there is no gap between songs.
    {
      const id = m.activeDeck, meta = metaRef.current[id], decks = decksRef.current;
      if (mixRef.current) { if (mixRef.current.deck !== id || trackMixGains(nowMs - mixRef.current.startMs).done) finishMix(); }
      else if (decks && m.state === 'PLAYING' && m.activeSegment?.type === 'music' && meta.kind === 'library' && meta.trackIdx + 1 < meta.tracks.length) {
        const el = decks[id];
        if (!el.paused && Number.isFinite(el.duration) && el.duration > 0) {
          const nextIdx = meta.trackIdx + 1;
          const prep = prepRef.current && prepRef.current.deck === id && prepRef.current.idx === nextIdx ? prepRef.current : null;
          const spare = getSpare(id);
          const act = trackMixDecision({ remainingMs: (el.duration - el.currentTime) * 1000, hasNext: true, msToBlockExit: m.musicExitMs === null ? null : m.musicExitMs - nowMs, mixing: false, prepared: !!prep, spareReady: spare.readyState >= 3 });
          if (act === 'prep') {
            clearEl(spare); spare.crossOrigin = 'anonymous'; spare.volume = 0; spare.preload = 'auto';
            spare.src = toPlayableSrc(meta.tracks[nextIdx].src); spare.load(); prepRef.current = { deck: id, idx: nextIdx };
          } else if (act === 'start') {
            meta.trackIdx = nextIdx; prepRef.current = null;
            spare.volume = 0; spare.muted = false;
            mixRef.current = { deck: id, from: el, to: spare, startMs: nowMs };
            decks[id] = spare; spareRef.current[id] = null;
            void spare.play().catch(() => undefined);
            pushLog(nowMs, `library: blending into song ${nextIdx + 1} of ${meta.tracks.length} (${TRACK_MIX_MS / 1000} s)`);
          }
        }
      }
    }
    const queued = eventsRef.current.splice(0, eventsRef.current.length);
    for (const e of queued) runEngine(e, nowMs);
    runEngine(undefined, nowMs);
    setFrame((n) => n + 1);
  }, [opts.albumsFailed, params.watchdogSec, runEngine, attachMeter, ensureMeter, finishMix, getSpare, pushLog, fillBlock]);

  const startInner = useCallback((): void => {
    const decks = ensureDecks();
    ensureMeter();
    void ctxRef.current?.resume().catch(() => undefined);
    const ros = rosRef.current;
    if (!ros.length) return;
    opts.onStart?.();
    // Unlock deck B inside this click (deck A is unlocked by its own real play below) so later programmatic plays are allowed (Safari/iOS need it per element).
    { const b = decks.B; b.src = SILENT_WAV; void b.play().then(() => { b.pause(); b.removeAttribute('src'); }).catch(() => undefined); }
    // The spare elements used for song-to-song blends need the same unlock, or Safari/iOS refuses their later programmatic play().
    (['A', 'B'] as DeckId[]).forEach((id) => { const sp = getSpare(id); sp.src = SILENT_WAV; void sp.play().then(() => { sp.pause(); sp.removeAttribute('src'); }).catch(() => undefined); });
    const probe = decks.A; probe.volume = 0.5;
    const mode = E.volumeWritable({ writable: true, target: 0.5, afterSet: probe.volume }).mode as 'crossfade' | 'hard-cut';
    const nowMs = Date.now();
    let idx = Math.max(0, Math.min(ros.length - 1, segmentIndexAt(ros, nowMs)));
    let seek: number | null = null;
    const seg0 = ros[idx];
    if (seg0.type === 'podcast') {
      const plan = E.resumePlan(seg0.startMs, nowMs, seg0.durationMs, true, params.nearEndSkipSec) as { action: string; seekToSec?: number };
      if (plan.action === 'seek' && (plan.seekToSec ?? 0) > 2) seek = plan.seekToSec ?? null;
      else if (plan.action !== 'seek') idx = Math.min(ros.length - 1, idx + 1);
    }
    if (idx !== Math.max(0, Math.min(ros.length - 1, segmentIndexAt(ros, nowMs)))) rosRef.current = E.rescheduleFrom(ros, idx, nowMs, null) as Segment[];
    const seg = rosRef.current[idx];
    const m0 = makeMachine(rosRef.current, idx, true, opts.albumsFailed, mode);
    machineRef.current = m0;
    logRef.current = [];
    metaRef.current = { A: emptyMeta(), B: emptyMeta() };
    loadSegmentOn('A', seg, params.musicSource, []);
    if (seek !== null) metaRef.current.A.pendingSeek = seek + (seg.startOffsetSec ?? 0);
    const out = E.tickOnce(m0, rosRef.current, nowMs, { type: 'START', gatePressed: true, segmentId: seg.id }) as unknown as TickOut;
    machineRef.current = out.machine; rosRef.current = out.runOfShow;
    if (seg.type === 'music') {
      const meta = metaRef.current.A;
      if (meta.kind === 'library' && meta.tracks.length) out.machine.trackLengthsMs = mixedLengthsMs(meta.tracks.map((t) => t.durationMs));
      const ex = E.musicExitAtMs(seg.startMs, E.paramsForSegment(seg, params), [], false, seg.plannedSource ?? params.musicSource, out.machine.trackLengthsMs);
      out.machine.musicExitMs = ex.exitAtMs; out.machine.musicExitReason = ex.reason;
    }
    applyActions(out.actions, out.machine, out.runOfShow, nowMs);
    const a = decks.A; a.volume = clamp01(out.machine.decks.A.volume); void a.play().catch(() => { if (!corsRetriedRef.current.A) pushLog(nowMs, 'browser refused to start audio'); });
    syncAudio(out.machine);
    setStarted(true);
    if (timerRef.current === null) timerRef.current = window.setInterval(step, params.tickMs);
  }, [applyActions, ensureDecks, ensureMeter, getSpare, loadSegmentOn, makeMachine, opts, params, pushLog, step, syncAudio]);

  const start = useCallback((): void => {
    setStartError(null);
    try { startInner(); } catch (err) {
      const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      setStartError(msg); pushLog(Date.now(), `START FAILED - ${msg}`);
      machineRef.current = null; setStarted(false);
    }
  }, [startInner, pushLog]);

  const stop = useCallback((): void => {
    if (timerRef.current !== null) { window.clearInterval(timerRef.current); timerRef.current = null; }
    const decks = decksRef.current;
    if (decks) (['A', 'B'] as DeckId[]).forEach((id) => { decks[id].pause(); decks[id].removeAttribute('src'); decks[id].load(); clearEl(spareRef.current[id]); });
    if (mixRef.current) { clearEl(mixRef.current.from); mixRef.current = null; }
    prepRef.current = null;
    metaRef.current = { A: emptyMeta(), B: emptyMeta() };
    if (tapRef.current) { try { tapRef.current.node.disconnect(); } catch { /* gone */ } tapRef.current = null; }
    attemptRef.current = null; setMeterState('idle'); machineRef.current = null; setStarted(false);
  }, []);

  // Keep the idle display and run of show current; never leave timers or audio behind on unmount.
  useEffect(() => { if (!machineRef.current || machineRef.current.state === 'IDLE') rosRef.current = opts.ros; }, [opts.ros]);
  useEffect(() => {
    const idle = window.setInterval(() => { if (!machineRef.current || machineRef.current.state === 'IDLE') setFrame((n) => n + 1); }, 1000);
    return () => { window.clearInterval(idle); if (tapRef.current) { try { tapRef.current.node.disconnect(); } catch { /* gone */ } tapRef.current = null; } void ctxRef.current?.close().catch(() => undefined); ctxRef.current = null; analyserRef.current = null; if (timerRef.current !== null) { window.clearInterval(timerRef.current); timerRef.current = null; } const d = decksRef.current; if (d) { d.A.pause(); d.B.pause(); d.A.removeAttribute('src'); d.B.removeAttribute('src'); } };
  }, []);

  const notifySongChange = useCallback((): void => { if (machineRef.current && machineRef.current.state !== 'IDLE') eventsRef.current.push({ type: 'SONG_CHANGE' }); }, []);
  const notifyFeedStale = useCallback((): void => { if (machineRef.current && machineRef.current.state !== 'IDLE') eventsRef.current.push({ type: 'FEED_STALE' }); }, []);

  /** Listener volume (master multiplier, 0–1). Applied to the live elements right away and remembered on this device. */
  const setMaster = useCallback((gain: number): void => {
    masterRef.current = clampMaster(gain); saveOnAirMaster(masterRef.current);
    if (machineRef.current && machineRef.current.state !== 'IDLE') syncAudio(machineRef.current);
    setFrame((n) => n + 1);
  }, [syncAudio]);
  /** Listener skip: ends the on-air podcast through the engine's own ENDED path. Only when the next deck is really ready, so a skip never drops to Library by accident. */
  const skipPodcast = useCallback((): boolean => {
    const m = machineRef.current; if (!m || m.state !== 'PLAYING' || m.activeSegment?.type !== 'podcast') return false;
    const sb = m.decks[m.activeDeck === 'A' ? 'B' : 'A']; if (sb.readyState < 3) return false;
    eventsRef.current.push({ type: 'ENDED' }); pushLog(Date.now(), 'listener skipped the podcast'); return true;
  }, [pushLog]);
  /** Listener seek on the real on-air element (podcast only; stays 3 s clear of the end so the engine still sees the natural end). */
  const seekBy = useCallback((sec: number): boolean => {
    const m = machineRef.current; const d = decksRef.current; if (!m || !d || m.state !== 'PLAYING' || m.activeSegment?.type !== 'podcast') return false;
    const el = d[m.activeDeck]; if (!el || !Number.isFinite(el.duration)) return false;
    try { el.currentTime = Math.min(Math.max(0, el.currentTime + sec), Math.max(0, el.duration - 3)); return true; } catch { return false; }
  }, []);

  /** A newer edition arrived: append its chain after the music block that is on air now (the current episode always finishes untouched). */
  const replaceFromNextBlock = useCallback((build: (afterMs: number) => Segment[]): boolean => {
    const m = machineRef.current; const ros = rosRef.current;
    if (!m || m.state !== 'PLAYING' || m.activeSegment?.type !== 'music') return false;
    const idx = ros.findIndex((s) => s.id === m.segmentId); if (idx < 0) return false;
    const fresh = build(ros[idx].endMs); if (!fresh.length) return false;
    rosRef.current = [...ros.slice(0, idx + 1), ...fresh].map((s, i) => ({ ...s, index: i + 1 }));
    m.nextSegment = rosRef.current[idx + 1] ?? null; m.afterNextSegment = rosRef.current[idx + 2] ?? null;
    pushLog(Date.now(), 'new edition appended after the current music block');
    return true;
  }, [pushLog]);

  /** Rewrite the part of the list that has not started (the next day's plan, a stand-in). The segment on air is never touched; false when it is not safely playing. */
  const extendRunOfShow = useCallback((build: (ros: Segment[], activeId: string | null) => Segment[] | null): boolean => {
    const m = machineRef.current; const ros = rosRef.current;
    if (!m || m.state !== 'PLAYING') return false;
    const next = build(ros, m.segmentId); if (!next || !next.length) return false;
    const idx = next.findIndex((s) => s.id === m.segmentId); if (idx < 0) return false;
    const wasLast = ros.findIndex((s) => s.id === m.segmentId) === ros.length - 1;   // on the last segment the engine's "next" is a wrap to the first one: that is what this replaces
    if (!wasLast && m.nextSegment && m.nextSegment.id !== (next[idx + 1]?.id ?? null)) return false; // a segment already queued must not change
    rosRef.current = next;
    m.nextSegment = next[idx + 1] ?? null; m.afterNextSegment = next[idx + 2] ?? null;
    pushLog(Date.now(), 'run of show extended (next day or stand-in)');
    return true;
  }, [pushLog]);

  const machine = machineRef.current ?? (rosRef.current.length ? makeMachine(rosRef.current, segmentIndexAt(rosRef.current, Date.now()), false, opts.albumsFailed, 'crossfade') : null);
  const activeMeta = machine ? metaRef.current[machine.activeDeck] : null;
  const blockTracks = activeMeta && activeMeta.kind === 'library' ? activeMeta.tracks : [];
  const blockTrack = blockTracks.length ? { title: blockTracks[Math.min(activeMeta?.trackIdx ?? 0, blockTracks.length - 1)].title, artist: blockTracks[Math.min(activeMeta?.trackIdx ?? 0, blockTracks.length - 1)].artist } : null;
  const activeVideo = useCallback((): HTMLMediaElement | null => { const m = machineRef.current; const d = decksRef.current; return m && d ? d[m.activeDeck] ?? null : null; }, []);
  // Set Level: real values only. Now = what the active element is actually outputting; Next = the level the standby source is set to (null until it has one).
  const decksNow = decksRef.current;
  const sbId: DeckId | null = machine ? (machine.activeDeck === 'A' ? 'B' : 'A') : null;
  const num = (v: number | null | undefined): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const levels: DeckLevels = machine && decksNow && sbId
    ? { now: { gain: num(decksNow[machine.activeDeck]?.volume), target: AUTO_LEVEL ? num(levelRef.current[machine.activeDeck].target) : null },
        next: { gain: metaRef.current[sbId].segmentId ? (AUTO_LEVEL ? (num(levelRef.current[sbId].target) !== null ? (levelRef.current[sbId].target as number) * masterRef.current : null) : masterRef.current) : null, target: null } }
    : { now: { gain: null, target: null }, next: { gain: null, target: null } };
  const canSkipPodcast = !!machine && machine.state === 'PLAYING' && machine.activeSegment?.type === 'podcast' && machine.decks[machine.activeDeck === 'A' ? 'B' : 'A'].readyState >= 3;
  const fo = failoverRef.current.status(Date.now());
  const musicBackup = fo.state === 'archive-ok' ? null : { message: fo.message, station: fo.backupStation };
  return { deadSince: gapRef.current.since, extendRunOfShow, musicBackup, levels, master: masterRef.current, setMaster, canSkipPodcast, skipPodcast, seekBy, startError, activeVideo, analyser: analyserRef.current, meterState, machine: machine as Machine, ros: rosRef.current, nowMs: Date.now(), logRing: logRef.current, started, blockTrack, blockTracks, start, stop, notifySongChange, notifyFeedStale, replaceFromNextBlock };
}
