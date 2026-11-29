/* Two vertical "Set Level" meters side by side, with a dial scale on the left and a dB scale on the right of each bar.
 * 10 segments = the 0–25 dial in 2.5 steps, lit from the bottom. Values come from the engine's real levels; no value = empty meter and "—".
 * The dB numbers come from the app's own volume curve (what the dial commands), not from a measurement. Sizes use the page's --u unit so it scales with the stage. */
import type { CSSProperties } from 'react';
import { LEVEL_SEGMENTS, readLevel, segmentFlags } from './setLevel';
import { DIAL_MAX, dbFromGain, gainFromDial } from '../utils/volumeScale';

export interface LevelProps { gain: number | null | undefined; target?: number | null; }

const u = (n: number): string => `calc(${n} * var(--u))`;
const MARKS = [25, 20, 15, 10, 5, 0];
const BAR_H = 200;
const dbText = (dial: number): string => { const db = dbFromGain(gainFromDial(dial)); return Number.isFinite(db) ? `${Math.round(db)}` : '−∞'; };
const small: CSSProperties = { fontSize: u(13), lineHeight: 1, color: 'rgba(235,240,255,0.55)', fontVariantNumeric: 'tabular-nums' };

function Scale({ side }: { side: 'dial' | 'db' }) {
  return (
    <div aria-hidden="true" style={{ position: 'relative', height: u(BAR_H), width: u(side === 'dial' ? 20 : 28), ...small }}>
      {MARKS.map((m) => (
        <span key={m} style={{ position: 'absolute', [side === 'dial' ? 'right' : 'left']: 0, bottom: `calc(${(m / DIAL_MAX) * 100}% - ${u(6)})` }}>{side === 'dial' ? m : dbText(m)}</span>
      ))}
    </div>
  );
}

function Meter({ title, gain, target }: LevelProps & { title: string }) {
  const r = readLevel(gain, target);
  const flags = segmentFlags(r);
  return (
    <div role="meter" aria-label={`${title}: ${r.label}`} aria-valuemin={0} aria-valuemax={25} aria-valuenow={r.dial ?? undefined} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: u(4), minWidth: 0 }}>
      <span style={{ ...small, color: 'rgba(235,240,255,0.85)' }}>{r.dial === null ? '—' : `${r.dial}/25`}</span>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: u(3) }}>
        <Scale side="dial" />
        <div style={{ display: 'flex', flexDirection: 'column-reverse', gap: u(3), height: u(BAR_H), width: u(20) }}>
          {flags.map((lit, i) => <span key={i} style={{ flex: 1, borderRadius: u(2), background: lit ? (r.state === 'rising' ? 'rgba(252,211,77,0.7)' : '#fcd34d') : 'rgba(255,255,255,0.1)' }} />)}
        </div>
        <Scale side="db" />
      </div>
      <span style={{ ...small, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{title}</span>
    </div>
  );
}

export default function SetLevelMeters({ now, next }: { now: LevelProps; next: LevelProps }) {
  return (
    <div data-segments={LEVEL_SEGMENTS}>
      <div style={{ ...small, textAlign: 'center', letterSpacing: '0.18em', textTransform: 'uppercase', marginBottom: u(4) }}>Set Level</div>
      <div style={{ display: 'flex', justifyContent: 'center', gap: u(12) }}>
        <Meter title="Now" {...now} />
        <Meter title="Next" {...next} />
      </div>
    </div>
  );
}
