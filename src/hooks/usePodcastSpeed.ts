import { useEffect, useRef, useState, type RefObject } from 'react';
import { SKIP_RATE } from '../utils/silenceSkip';

export const PODCAST_SPEEDS = [1, 1.25, 1.5, 1.75, 2] as const;
export const SPEED_STORAGE_KEY = 'ajn.podcastSpeed.v1';

export const nextSpeed = (rate: number): number => PODCAST_SPEEDS[(PODCAST_SPEEDS.findIndex((s) => s === rate) + 1) % PODCAST_SPEEDS.length];
export const loadSpeed = (s: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): number => {
  try { const v = Number(s?.getItem(SPEED_STORAGE_KEY)); return PODCAST_SPEEDS.some((x) => x === v) ? v : 1; } catch { return 1; }
};

/** Playback speed for podcasts only. Everything else is held at 1x. Skip-silence's temporary fast rate is left alone. */
export function usePodcastSpeed(mediaRef: RefObject<HTMLMediaElement | null>, isPodcast: boolean, sourceKey: string): { speed: number; cycle: () => void } {
  const [speed, setSpeed] = useState<number>(() => loadSpeed());
  const wasApplied = useRef(false);
  useEffect(() => {
    const m = mediaRef.current;
    if (!m) return undefined;
    if (!isPodcast) {
      if (wasApplied.current) { m.defaultPlaybackRate = 1; m.playbackRate = 1; wasApplied.current = false; }
      return undefined;
    }
    wasApplied.current = true;
    m.defaultPlaybackRate = speed;
    m.playbackRate = speed;
    // A new source, or skip-silence returning to an older rate, must come back to the chosen speed.
    const keep = () => { if (m.playbackRate !== speed && m.playbackRate !== SKIP_RATE) m.playbackRate = speed; };
    m.addEventListener('ratechange', keep);
    m.addEventListener('loadedmetadata', keep);
    return () => { m.removeEventListener('ratechange', keep); m.removeEventListener('loadedmetadata', keep); };
  }, [mediaRef, isPodcast, speed, sourceKey]);
  const cycle = () => setSpeed((cur) => {
    const next = nextSpeed(cur);
    try { globalThis.localStorage?.setItem(SPEED_STORAGE_KEY, String(next)); } catch { /* private mode: this visit only */ }
    return next;
  });
  return { speed, cycle };
}
