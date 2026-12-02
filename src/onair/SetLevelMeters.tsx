/* Two vertical "Set Level" meters side by side, with a dial scale on the left and a dB scale on the right of each bar.
 * 10 segments = the 0–25 dial in 2.5 steps, lit from the bottom. Values come from the engine's real levels; no value = empty meter and "—".
 * The dB numbers come from the app's own volume curve (what the dial commands), not from a measurement. Sizes use the page's --u unit so it scales with the stage. */
import type { CSSProperties } from 'react';
import { LEVEL_SEGMENTS, readLevel, segmentFlags } from './setLevel';
import { DIAL_MAX, dbFromGain, gainFromDial } from '../utils/volumeScale';

export interface LevelProps { gain: number | null | undefined; target?: number | null; }

const u = (n: number): string => `calc(${n} * var(--u))`;
const MARKS = [25, 20, 15, 10, 5, 0];
const BAR_H = 160;
const dbText = (dial: number): string => { const db = dbFromGain(gainFromDial(dial)); return Number.isFinite(db) ? `${Math.round(db)}` : '−∞'; };
const small: CSSProperties = { fontSize: u(12), lineHeight: 1, color: 'rgba(235,240,255,0.7)', fontVariantNumeric: 'tabular-nums' };

function SharedScale() {
  return (
    <div aria-hidden="true" style={{ position: 'relative', height: u(BAR_H), width: u(32), display: 'flex', justifyContent: 'center', ...small, fontSize: u(11), color: '#94a3b8' }}>
      {MARKS.map((m) => (
        <span key={m} style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)', bottom: `calc(${(m / DIAL_MAX) * 100}% - ${u(6)})`, whiteSpace: 'nowrap' }}>
          {m} <span style={{ fontSize: u(9), opacity: 0.7 }}>({dbText(m)})</span>
        </span>
      ))}
    </div>
  );
}

function MeterColumn({ title, gain, target }: LevelProps & { title: string }) {
  const r = readLevel(gain, target);
  const flags = segmentFlags(r);
  return (
    <div role="meter" aria-label={`${title}: ${r.label}`} aria-valuemin={0} aria-valuemax={25} aria-valuenow={r.dial ?? undefined} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: u(4), flex: 1, minWidth: 0 }}>
      <div style={{ display: 'flex', flexDirection: 'column-reverse', gap: u(2), height: u(BAR_H), width: u(22), background: 'rgba(0,0,0,0.4)', borderRadius: u(4), padding: u(2), border: '1px solid #1e293b' }}>
        {flags.map((lit, i) => <span key={i} style={{ flex: 1, borderRadius: u(1.5), background: lit ? (r.state === 'rising' ? '#38bdf8' : '#10b981') : 'rgba(255,255,255,0.08)' }} />)}
      </div>
      <span style={{ ...small, textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700, color: '#38bdf8' }}>{title}: {r.dial === null ? '—' : `${r.dial}`}</span>
    </div>
  );
}

export default function SetLevelMeters({ now, next }: { now: LevelProps; next: LevelProps }) {
  return (
    <div data-segments={LEVEL_SEGMENTS} style={{ background: '#0a0e14', borderTop: '2px solid #10b981', borderRadius: u(10), padding: u(8) }}>
      <div style={{ ...small, textAlign: 'center', letterSpacing: '0.18em', textTransform: 'uppercase', marginBottom: u(4), fontWeight: 800, color: '#10b981' }}>Master Gain / Level Meters</div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: u(6) }}>
        <MeterColumn title="Now Vol" {...now} />
        <SharedScale />
        <MeterColumn title="Next Vol" {...next} />
      </div>
    </div>
  );
}

