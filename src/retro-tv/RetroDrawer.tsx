/* Slide-in picker for RETRO TV: pick a decade and a category. Same keys as the Music Wall / Classic TV drawers (ck-key tiles). */
import { DECADES, KINDS, KIND_LABEL, type DecadeId, type KindId, type RetroDecade } from './types';

export default function RetroDrawer({ decades, decadeId, kind, onPick }: { decades: RetroDecade[]; decadeId: DecadeId; kind: KindId; onPick: (d: DecadeId, k: KindId) => void }) {
  const dec = decades.find((d) => d.id === decadeId);
  const have = new Map((dec?.channels ?? []).map((c) => [c.kind, c.clips.length]));
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain pr-0.5" data-testid="retro-drawer">
      <div>
        <p className="mb-1 text-[11px] uppercase tracking-wider text-neutral-500">Decade</p>
        <div className="grid grid-cols-2 gap-1.5">
          {DECADES.map((id) => {
            const d = decades.find((x) => x.id === id); if (!d) return null;
            const n = d.channels.find((c) => c.kind === 'mix')?.clips.length ?? 0;
            return (
              <button key={id} type="button" aria-pressed={id === decadeId} data-testid={`retro-decade-${id}`} onClick={() => onPick(id, have.has(kind) || id === decadeId ? kind : 'mix')}
                className={`ck-key ck-key--genre flex-col gap-0${id === decadeId ? ' is-latched' : ''}`}><span>{id.toUpperCase()}</span><span className="text-[10px] font-normal text-neutral-400">{n}</span></button>
            );
          })}
        </div>
      </div>
      <div>
        <p className="mb-1 text-[11px] uppercase tracking-wider text-neutral-500">Category in the {decadeId}</p>
        <div className="grid grid-cols-2 gap-1.5">
          {KINDS.filter((k) => have.has(k)).map((k) => (
            <button key={k} type="button" aria-pressed={k === kind} data-testid={`retro-kind-${k}`} onClick={() => onPick(decadeId, k)}
              className={`ck-key ck-key--genre flex-col gap-0${k === kind ? ' is-latched' : ''}`}><span>{KIND_LABEL[k].toUpperCase()}</span><span className="text-[10px] font-normal text-neutral-400">{have.get(k)}</span></button>
          ))}
        </div>
      </div>
    </div>
  );
}
