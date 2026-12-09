/* PLAY / PAUSE / STOP as lit cockpit rocker switches (replaces the single Start/Pause button on every wall page).
 * Truthful states only: PLAY is lit while a clip plays, PAUSE while it is paused, STOP while nothing is on air (doors shut, Start screen). */
import './rockers.css';

interface Props {
  started: boolean;            // a clip has been put on air (currentId set)
  paused: boolean;
  canPlay: boolean;            // players ready and no door move in progress
  onPlay: () => void;          // start the first clip, or resume
  onPause: () => void;         // toggle pause / resume
  onStop: () => void;          // pause everything, shut the doors, back to the Start screen
  size?: 'md' | 'sm';
  playTestId?: string;
}

let ctxA: AudioContext | null = null;
/** short mechanical tick, only when Door sound is on; silent if audio is blocked */
function tick(): void {
  try {
    if (localStorage.getItem('ajn.barnDoors.sound') === '0') return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctxA ??= new AC();
    const t = ctxA.currentTime; const o = ctxA.createOscillator(); const g = ctxA.createGain();
    o.type = 'square'; o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(60, t + 0.05);
    g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    o.connect(g).connect(ctxA.destination); o.start(t); o.stop(t + 0.07);
  } catch { /* no audio */ }
}

function Rocker({ kind, on, disabled, label, symbol, onClick, testId }: { kind: 'play' | 'pause' | 'stop'; on: boolean; disabled: boolean; label: string; symbol: string; onClick: () => void; testId?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} data-testid={testId} onClick={() => { tick(); onClick(); }} className={`rk-bezel rk-bezel--${kind}`}>
      <span className="rk-cap"><span className="rk-sym" aria-hidden>{symbol}</span><span className="rk-lbl">{label}</span></span>
    </button>
  );
}

export default function TransportRockers({ started, paused, canPlay, onPlay, onPause, onStop, size = 'md', playTestId }: Props) {
  return (
    <div role="group" aria-label="Transport" className={`rk-panel ${size === 'sm' ? 'rk-panel--sm' : ''}`}>
      <Rocker kind="play" on={started && !paused} disabled={!canPlay || (started && !paused)} label={started ? 'PLAY' : 'START'} symbol="▶" onClick={onPlay} testId={playTestId} />
      <Rocker kind="pause" on={started && paused} disabled={!canPlay || !started} label="PAUSE" symbol="⏸" onClick={onPause} />
      <Rocker kind="stop" on={!started} disabled={!started} label="STOP" symbol="⏹" onClick={onStop} />
    </div>
  );
}
