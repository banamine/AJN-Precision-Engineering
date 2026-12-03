import { lineupPageAt, lineupTime, rowWeight, type LineupRow } from './lineupView';

/** TV-guide style listing of the whole broadcast day in Denver time. The row on air is lit; rows already aired are dimmed.
 *  Pages change every 15 s (see lineupPageAt); the page that holds the show on air comes first. */
export default function TodaysLineup({ rows, nowMs, turnStartMs }: { rows: LineupRow[]; nowMs: number; turnStartMs: number }) {
  if (!rows.length) return <div className="lineup-empty">The day's schedule is not built yet.</div>;
  const page = lineupPageAt(rows, nowMs, turnStartMs);
  const cell = (r: LineupRow) => {
    const on = r.startMs <= nowMs && nowMs < r.endMs;
    const past = r.endMs <= nowMs;
    return (
      <div key={`${r.key}@${r.startMs}`} className={`lineup-row lineup-${r.kind}${on ? ' is-now' : ''}${past ? ' is-past' : ''}`} data-testid={on ? 'lineup-now' : undefined}>
        <span className="lineup-time">{lineupTime(r.startMs)}</span>
        <span className="lineup-main"><span className="lineup-title">{r.title}</span>{r.sub && r.kind !== 'music' ? <span className="lineup-sub">{r.sub}</span> : null}</span>
        {on ? <span className="lineup-onair">ON AIR</span> : null}
      </div>
    );
  };
  return (
    <div className="lineup" data-testid="todays-lineup">
      <div className="lineup-list" style={{ gridTemplateRows: page.rows.map((r) => `${rowWeight(r)}fr`).join(' ') }}>{page.rows.map(cell)}</div>
      <div className="lineup-foot"><span>Denver time (MT)</span><span>Page {page.pageIndex + 1} of {page.pageCount}</span></div>
    </div>
  );
}
