/* The two barn-door leaves + their CSS. Put inside a positioned stage that has className "bd-stage".
 * Pictures: public/barn-doors/door-left.jpg / door-right.jpg (cut from the Gemini reference video).
 * The brass plate is drawn here so it can show any text; it is split across the two leaves at the seam. */
import { CLOSE_MS, OPEN_MS } from './engine';

const CSS = `
.bd-stage{container-type:inline-size}
.bd-leaf{position:absolute;top:0;bottom:0;width:50%;z-index:10;background-size:100% 100%;overflow:hidden;transition-property:transform;transition-timing-function:cubic-bezier(.55,0,.3,1);will-change:transform;box-shadow:0 0 24px rgba(0,0,0,.6)}
.bd-plate{position:absolute;top:47%;width:46cqw;padding:1.1cqw 1.6cqw;display:flex;flex-direction:column;align-items:center;text-align:center;gap:.4cqw;color:#2b1d05;font-family:Georgia,'Times New Roman',serif;
  background:linear-gradient(180deg,#e2c982 0%,#b8964a 48%,#d3b469 100%);border:.35cqw solid #7a5d1e;border-radius:.8cqw;box-shadow:inset 0 0 1.2cqw rgba(255,240,190,.5),0 .5cqw 1.2cqw rgba(0,0,0,.55)}
.bd-plate-label{font-size:clamp(9px,2.6cqw,30px);font-weight:700;letter-spacing:.14em;text-transform:uppercase}
.bd-plate-title{font-size:clamp(10px,3cqw,36px);line-height:1.15;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
@media (prefers-reduced-motion: reduce){.bd-leaf{transition-duration:.01s !important}}
`;

export default function DoorLeaves({ closed, label, title }: { closed: boolean; label: string; title: string }) {
  const leaf = (side: 'l' | 'r') => (
    <div className="bd-leaf" data-testid={`barn-door-${side}`} style={{
      [side === 'l' ? 'left' : 'right']: 0,
      backgroundImage: `url(/barn-doors/door-${side === 'l' ? 'left' : 'right'}.jpg)`,
      transform: closed ? 'translateX(0)' : `translateX(${side === 'l' ? '-101%' : '101%'})`,
      transitionDuration: `${(closed ? CLOSE_MS : OPEN_MS) / 1000}s`,
    }}>
      <div aria-hidden className="bd-plate" style={{ [side === 'l' ? 'right' : 'left']: 0, transform: `translate(${side === 'l' ? '50%' : '-50%'}, -50%)` }}>
        <span className="bd-plate-label">{label}</span>
        <span className="bd-plate-title">{title}</span>
      </div>
    </div>
  );
  return <><style>{CSS}</style>{leaf('l')}{leaf('r')}</>;
}
