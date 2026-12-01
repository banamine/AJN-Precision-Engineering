/* Minimal typed wrapper for the YouTube IFrame Player API. Same host/iframe approach the News wall uses. */
export interface YTPlayer {
  loadVideoById(id: string): void; playVideo(): void; pauseVideo(): void; stopVideo(): void; destroy(): void; getPlayerState(): number;
}
interface YTNamespace {
  Player: new (el: HTMLElement, opts: {
    host?: string;
    events: { onReady: () => void; onStateChange: (e: { data: number }) => void; onError: (e: { data: number }) => void };
  }) => YTPlayer;
}
interface YTWindow { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void }
const w = (): YTWindow => window as unknown as YTWindow;

/** Must match the embed's origin (youtube-nocookie.com), otherwise the API's postMessage is rejected. */
export const YT_HOST = 'https://www.youtube-nocookie.com';
export const YT_ENDED = 0, YT_PLAYING = 1, YT_PAUSED = 2, YT_BUFFERING = 3;
const SCRIPT_SRC = 'https://www.youtube.com/iframe_api';
const API_TIMEOUT_MS = 12000;
let apiPromise: Promise<YTNamespace> | null = null;

export function loadYouTubeApi(): Promise<YTNamespace> {
  const have = w().YT;
  if (have?.Player) return Promise.resolve(have);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const prev = w().onYouTubeIframeAPIReady;
    let poll: number | undefined; let timer: number | undefined; let added: HTMLScriptElement | null = null;
    const cleanup = () => { window.clearInterval(poll); window.clearTimeout(timer); };
    const ok = () => { const y = w().YT; if (y?.Player) { cleanup(); resolve(y); return true; } return false; };
    const fail = (msg: string) => { cleanup(); added?.remove(); apiPromise = null; reject(new Error(msg)); };
    w().onYouTubeIframeAPIReady = () => { try { prev?.(); } catch { /* another consumer's failure must not block us */ } ok(); };
    // backup: another loader may replace the callback above, so also poll for the API
    poll = window.setInterval(ok, 250);
    timer = window.setTimeout(() => fail(`YouTube player script (${SCRIPT_SRC}) did not load within ${API_TIMEOUT_MS / 1000}s. It may be blocked, offline, or blocked by the preview sandbox.`), API_TIMEOUT_MS);
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
    if (existing) existing.addEventListener('error', () => fail('YouTube player script failed to load.'), { once: true });
    else {
      added = document.createElement('script');
      added.src = SCRIPT_SRC; added.async = true;
      added.onerror = () => fail('YouTube player script failed to load (blocked or offline).');
      document.head.appendChild(added);
    }
  });
  return apiPromise;
}

export function errorText(code: number): string {
  switch (code) {
    case 2: return 'invalid video id';
    case 5: return 'player error (HTML5)';
    case 100: return 'video removed or private';
    case 101: case 150: return 'embedding disabled by the owner';
    default: return `error ${code}`;
  }
}
