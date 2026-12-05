import type { AreaPanel } from './aroundTheApp';

/** One "around the app" panel: a short list, each row a heading and a small line under it. Plain text, no links (On Air is a display page). */
export default function AroundTheApp({ panel }: { panel: AreaPanel | null }) {
  if (!panel) return null;
  return (
    <ul className="around" data-testid={`around-${panel.tag.toLowerCase()}`} aria-label={panel.title}>
      {panel.items.map((it, i) => (
        <li key={`${i}-${it.head}`} className="around-row">
          <span className="around-head">{it.head}</span>
          {it.sub ? <span className="around-sub">{it.sub}</span> : null}
        </li>
      ))}
    </ul>
  );
}
