/* Set Level meters + listener transport for On Air, styled as a cockpit panel: recessed panel, metal keycaps with a lit LED when live, a guarded red skip key, a fader.
 * Skip uses the same engine path as a natural end; nothing here fakes a level. Sized in the page's --u unit and never allowed to shrink. */
import type { CSSProperties, ReactElement } from 'react';
import { Rewind, FastForward, RotateCcw, RotateCw, SkipForward, Minus, Plus } from 'lucide-react';
import type { OnAirPlayout } from './useOnAirPlayout';
import SetLevelMeters from './SetLevelMeters';
import { DIAL_MAX, DIAL_SLIDER_STEP, dialFromGain, gainFromDial } from '../utils/volumeScale';

const u = (n: number): string => `calc(${n} * var(--u))`;
const icon = { width: u(18), height: u(18) } as const;

const CSS = `
.ob-panel{position:relative;flex:0 0 auto;min-width:0;display:flex;flex-direction:column;gap:${u(10)};padding:${u(12)} ${u(10)};border-radius:${u(12)};border:1px solid #1e293b;border-left:2px solid #38bdf8;
  background:#111622;box-shadow:0 4px 12px rgba(0,0,0,.5)}
.ob-label{font-size:${u(11)};letter-spacing:.22em;text-transform:uppercase;text-align:center;color:#38bdf8;font-weight:800}
.ob-row{display:flex;justify-content:center;gap:${u(6)};flex-wrap:wrap}
.onair-controls button.ob-key{min-width:${u(44)};min-height:${u(44)};position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${u(2)};flex:1;height:${u(44)};padding:${u(6)} ${u(8)};cursor:pointer;
  color:var(--c);border-radius:${u(8)};border:1px solid #334155;
  background:#1e293b;box-shadow:0 2px 4px rgba(0,0,0,.4);transition:all .1s}
.onair-controls button.ob-key .cap{font-size:${u(13)};font-weight:800;letter-spacing:0.04em;line-height:1;color:#ffffff}
.onair-controls button.ob-key:active:not(:disabled){transform:translateY(1px);background:#334155}
.onair-controls button.ob-key:focus-visible{outline:2px solid var(--c);outline-offset:2px}
.onair-controls button.ob-key:disabled{cursor:default;opacity:0.4}
.onair-controls button.ob-skip{min-width:${u(148)};min-height:${u(44)};position:relative;display:flex;align-items:center;justify-content:center;gap:${u(8)};width:100%;height:${u(44)};margin-top:${u(4)};cursor:pointer;overflow:hidden;
  font-size:${u(14)};font-weight:900;letter-spacing:.12em;text-transform:uppercase;color:#05070a;border-radius:${u(8)};border:1px solid #f97316;
  background:#e06d3b;box-shadow:0 4px 12px rgba(224,109,59,0.35);transition:all .1s}
.onair-controls button.ob-skip:active:not(:disabled){transform:translateY(1px);filter:brightness(0.9)}
.onair-controls button.ob-skip:disabled{cursor:default;opacity:0.4;background:#334155;color:#94a3b8;border-color:#475569}
.ob-fader-wrap{display:flex;flex-direction:column;gap:${u(4)};background:#0a0e14;padding:${u(8)};border-radius:${u(8)};border:1px solid #1e293b}
.ob-fader{display:flex;align-items:center;gap:${u(8)};font-size:${u(12)};color:#cbd5e1;font-weight:700}
.onair-controls .ob-fader input{flex:1;min-width:0;min-height:0;height:${u(22)};background:transparent;-webkit-appearance:none;appearance:none;margin:0}
.ob-fader input::-webkit-slider-runnable-track{height:${u(6)};border-radius:${u(3)};border:1px solid #334155;background:linear-gradient(180deg,#0c101a,#2a3248)}
.ob-fader input::-moz-range-track{height:${u(6)};border-radius:${u(3)};border:1px solid #334155;background:linear-gradient(180deg,#0c101a,#2a3248)}
.ob-fader input::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:${u(14)};height:${u(20)};margin-top:-${u(8)};border-radius:${u(3)};border:1px solid #04060b;background:linear-gradient(180deg,#cbd5e1 0%,#64748b 48%,#334155 52%,#1e293b 100%)}
.ob-fader input::-moz-range-thumb{width:${u(14)};height:${u(20)};border-radius:${u(3)};border:1px solid #04060b;background:linear-gradient(180deg,#cbd5e1,#334155)}
.ob-step-btn{width:${u(32)};height:${u(32)};border-radius:6px;background:#1e293b;border:1px solid #334155;color:#f8fafc;display:flex;align-items:center;justify-content:center;cursor:pointer;font-weight:bold}
.ob-step-btn:hover{background:#334155;border-color:#38bdf8}
`;

export default function OnAirControls({ playout }: { playout: OnAirPlayout }) {
  const podcast = playout.machine?.activeSegment?.type === 'podcast';
  const curDial = dialFromGain(playout.master);
  const key = (label: string, sec: number, rgb: string, node: ReactElement, caption: string) => (
    <button type="button" className="ob-key" style={{ ['--c' as string]: `rgb(${rgb})` } as CSSProperties} aria-label={label} title={label} disabled={!podcast} onClick={() => playout.seekBy(sec)}>
      {node}<span className="cap">{caption}</span>
    </button>
  );
  return (
    <div className="onair-controls ob-panel" data-testid="on-air-controls">
      <style>{CSS}</style>
      <SetLevelMeters now={playout.levels.now} next={playout.levels.next} />
      <div className="ob-fader-wrap">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: u(11), color: '#38bdf8', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 800 }}>
          <span>Volume Control</span>
          <span style={{ color: '#fcd34d', fontVariantNumeric: 'tabular-nums' }}>{Math.round(curDial * 2) / 2} / {DIAL_MAX}</span>
        </div>
        <div className="ob-fader">
          <button type="button" className="ob-step-btn" onClick={() => playout.setMaster(gainFromDial(Math.max(0, curDial - 1)))} aria-label="Decrease volume" title="Decrease volume">
            <Minus style={{ width: u(14), height: u(14) }} />
          </button>
          <input type="range" min={0} max={DIAL_MAX} step={DIAL_SLIDER_STEP} value={curDial} aria-label="On Air volume" data-testid="on-air-volume"
            onChange={(e) => playout.setMaster(gainFromDial(Number(e.target.value)))} />
          <button type="button" className="ob-step-btn" onClick={() => playout.setMaster(gainFromDial(Math.min(DIAL_MAX, curDial + 1)))} aria-label="Increase volume" title="Increase volume">
            <Plus style={{ width: u(14), height: u(14) }} />
          </button>
        </div>
      </div>
      <div className="ob-label">Transport Controls</div>
      <div className="ob-row">
        {key('Back 30 seconds', -30, '96,165,250', <Rewind style={icon} />, '−30s')}
        {key('Back 15 seconds', -15, '56,189,248', <RotateCcw style={icon} />, '−15s')}
        {key('Forward 15 seconds', 15, '74,222,128', <RotateCw style={icon} />, '+15s')}
        {key('Forward 30 seconds', 30, '52,211,153', <FastForward style={icon} />, '+30s')}
      </div>
      <button type="button" className="ob-skip" disabled={!playout.canSkipPodcast} onClick={() => playout.skipPodcast()}
        title={podcast ? (playout.canSkipPodcast ? 'Skip to what is next' : 'Next is still loading') : 'Skip is for podcasts'}>
        <SkipForward style={icon} fill="currentColor" /> Skip Podcast
      </button>
    </div>
  );
}

