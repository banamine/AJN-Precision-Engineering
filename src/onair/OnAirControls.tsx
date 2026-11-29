/* Set Level meters + listener transport for On Air, styled as a cockpit panel: recessed panel, metal keycaps with a lit LED when live, a guarded red skip key, a fader.
 * Skip uses the same engine path as a natural end; nothing here fakes a level. Sized in the page's --u unit and never allowed to shrink. */
import type { CSSProperties, ReactElement } from 'react';
import { Rewind, FastForward, RotateCcw, RotateCw, SkipForward } from 'lucide-react';
import type { OnAirPlayout } from './useOnAirPlayout';
import SetLevelMeters from './SetLevelMeters';
import { DIAL_MAX, DIAL_SLIDER_STEP, dialFromGain, gainFromDial } from '../utils/volumeScale';

const u = (n: number): string => `calc(${n} * var(--u))`;
const icon = { width: u(15), height: u(15) } as const;

const CSS = `
.ob-panel{position:relative;flex:0 0 auto;min-width:0;display:flex;flex-direction:column;gap:${u(8)};padding:${u(10)} ${u(8)} ${u(8)};border-radius:${u(8)};border:1px solid #05070d;
  background:linear-gradient(180deg,#0c1018,#0a0d15);box-shadow:inset 0 ${u(2)} ${u(6)} rgba(0,0,0,.75),0 1px 0 rgba(255,255,255,.07)}
.ob-panel::before,.ob-panel::after{content:"";position:absolute;top:${u(5)};width:${u(5)};height:${u(5)};border-radius:50%;background:radial-gradient(circle at 35% 30%,#8b93a7,#2a3040 70%);box-shadow:0 0 0 1px #05070d}
.ob-panel::before{left:${u(5)}}.ob-panel::after{right:${u(5)}}
.ob-label{font-size:${u(10)};letter-spacing:.22em;text-transform:uppercase;text-align:center;color:#7d869b;text-shadow:0 1px 0 rgba(0,0,0,.9)}
.ob-row{display:flex;justify-content:center;gap:${u(4)};flex-wrap:wrap}
.onair-controls button.ob-key{min-width:0;min-height:0;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:${u(2)};width:${u(32)};height:${u(38)};padding:${u(3)} 0 ${u(4)};cursor:pointer;
  color:var(--c);border-radius:${u(5)};border:1px solid #04060b;
  background:linear-gradient(180deg,#444d63 0%,#2a3144 45%,#1d2333 55%,#151a28 100%);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.28),inset 0 -${u(2)} 0 rgba(0,0,0,.55),0 ${u(2)} 0 #04060b,0 ${u(4)} ${u(5)} rgba(0,0,0,.6);transition:transform .05s,box-shadow .05s}
.ob-key .led{position:absolute;top:${u(4)};left:22%;right:22%;height:${u(3)};border-radius:${u(2)};background:var(--c);box-shadow:0 0 ${u(7)} var(--c),0 0 ${u(2)} var(--c)}
.ob-key .cap{font-size:${u(10)};font-weight:800;letter-spacing:.06em;line-height:1;color:#c9d0df;text-shadow:0 1px 0 rgba(0,0,0,.9)}
.ob-key:active:not(:disabled){transform:translateY(${u(2)});box-shadow:inset 0 ${u(2)} ${u(5)} rgba(0,0,0,.8),0 0 0 #04060b}
.ob-key:focus-visible{outline:2px solid var(--c);outline-offset:2px}
.ob-key:disabled{cursor:default;color:#4c5468;filter:saturate(.3)}
.ob-key:disabled .led{background:#0a0d15;box-shadow:inset 0 0 2px #000}
.ob-key:disabled .cap{color:#5a6378}
.onair-controls button.ob-skip{min-width:0;min-height:0;position:relative;display:flex;align-items:center;justify-content:center;gap:${u(7)};width:100%;height:${u(30)};margin-top:${u(2)};padding-top:${u(5)};cursor:pointer;overflow:hidden;
  font-size:${u(13)};font-weight:900;letter-spacing:.14em;text-transform:uppercase;color:#ffd9d9;text-shadow:0 1px 0 rgba(0,0,0,.9);border-radius:${u(5)};border:1px solid #1a0505;
  background:linear-gradient(180deg,#8a2a2a 0%,#5c1414 50%,#420d0d 52%,#2e0808 100%);
  box-shadow:inset 0 1px 0 rgba(255,160,160,.35),inset 0 -${u(2)} 0 rgba(0,0,0,.5),0 ${u(2)} 0 #1a0505,0 ${u(4)} ${u(5)} rgba(0,0,0,.6),0 0 ${u(8)} rgba(248,113,113,.35)}
.ob-skip::before{content:"";position:absolute;left:0;right:0;top:0;height:${u(4)};background:repeating-linear-gradient(135deg,#f5c542 0 ${u(5)},#14100a ${u(5)} ${u(10)});opacity:.9}
.ob-skip:active:not(:disabled){transform:translateY(${u(2)});box-shadow:inset 0 ${u(2)} ${u(6)} rgba(0,0,0,.8)}
.ob-skip:disabled{cursor:default;color:#7a5a5a;filter:saturate(.25);box-shadow:inset 0 -${u(2)} 0 rgba(0,0,0,.5),0 ${u(2)} 0 #1a0505}
.ob-skip:focus-visible{outline:2px solid #f87171;outline-offset:2px}
.ob-fader{display:flex;align-items:center;gap:${u(6)};font-size:${u(11)};color:#8a93a8;text-shadow:0 1px 0 rgba(0,0,0,.9)}
.onair-controls .ob-fader input{flex:1;min-width:0;min-height:0;height:${u(18)};background:transparent;-webkit-appearance:none;appearance:none;margin:0}
.ob-fader input::-webkit-slider-runnable-track{height:${u(6)};border-radius:${u(3)};border:1px solid #04060b;background:linear-gradient(180deg,#0c101a,#2a3248);box-shadow:inset 0 1px ${u(3)} #000}
.ob-fader input::-moz-range-track{height:${u(6)};border-radius:${u(3)};border:1px solid #04060b;background:linear-gradient(180deg,#0c101a,#2a3248)}
.ob-fader input::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:${u(14)};height:${u(18)};margin-top:-${u(7)};border-radius:${u(3)};border:1px solid #04060b;
  background:linear-gradient(180deg,#9aa3b8 0%,#5a6378 48%,#2e3546 52%,#20263a 100%);box-shadow:inset 0 1px 0 rgba(255,255,255,.5),0 ${u(2)} ${u(3)} rgba(0,0,0,.7)}
.ob-fader input::-moz-range-thumb{width:${u(14)};height:${u(18)};border-radius:${u(3)};border:1px solid #04060b;background:linear-gradient(180deg,#9aa3b8,#2e3546)}
.ob-fader b{min-width:${u(34)};text-align:right;font-weight:700;color:#fcd34d;font-variant-numeric:tabular-nums}
`;

export default function OnAirControls({ playout }: { playout: OnAirPlayout }) {
  const podcast = playout.machine?.activeSegment?.type === 'podcast';
  const key = (label: string, sec: number, rgb: string, node: ReactElement, caption: string) => (
    <button type="button" className="ob-key" style={{ ['--c' as string]: `rgb(${rgb})` } as CSSProperties} aria-label={label} title={label} disabled={!podcast} onClick={() => playout.seekBy(sec)}>
      <span className="led" aria-hidden="true" />{node}<span className="cap">{caption}</span>
    </button>
  );
  return (
    <div className="onair-controls ob-panel" data-testid="on-air-controls">
      <style>{CSS}</style>
      <SetLevelMeters now={playout.levels.now} next={playout.levels.next} />
      <label className="ob-fader">
        <span style={{ letterSpacing: '0.12em', textTransform: 'uppercase' }}>Vol</span>
        <input type="range" min={0} max={DIAL_MAX} step={DIAL_SLIDER_STEP} value={dialFromGain(playout.master)} aria-label="On Air volume" data-testid="on-air-volume"
          onChange={(e) => playout.setMaster(gainFromDial(Number(e.target.value)))} />
        <b>{Math.round(dialFromGain(playout.master) * 2) / 2}/{DIAL_MAX}</b>
      </label>
      <div className="ob-label">Transport</div>
      <div className="ob-row">
        {key('Back 30 seconds', -30, '96,165,250', <Rewind style={icon} />, '−30')}
        {key('Back 15 seconds', -15, '56,189,248', <RotateCcw style={icon} />, '−15')}
        {key('Forward 15 seconds', 15, '74,222,128', <RotateCw style={icon} />, '+15')}
        {key('Forward 30 seconds', 30, '52,211,153', <FastForward style={icon} />, '+30')}
      </div>
      <button type="button" className="ob-skip" disabled={!playout.canSkipPodcast} onClick={() => playout.skipPodcast()}
        title={podcast ? (playout.canSkipPodcast ? 'Skip to what is next' : 'Next is still loading') : 'Skip is for podcasts'}>
        <SkipForward style={icon} fill="currentColor" />Skip podcast
      </button>
    </div>
  );
}
