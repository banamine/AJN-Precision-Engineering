// Episode list inside the Classic TV drawer: search box (for long shows), seasons, and pages of 50. Short shows look exactly as before.
import { useMemo, useState } from 'react';
import { clampPage, matchEpisodes, pageCount, pageOfIndex, pageSlice, PAGE_SIZE, tidyTitle } from './episodeTitles';
import type { TcEpisode, TcShow } from './types';

const fmtDur = (s: number) => { if (!s) return ''; const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`; };
const QUERY_KEY = '__search';
const CLAMP2 = { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden' } as const;   // long titles: two lines, the full title is the hover text

export interface EpisodeBrowserProps { show: TcShow; currentId: string | null; canPlay: boolean; onPlayEpisode: (id: string) => void; tidy: boolean; newestFirst: boolean }

function Pager({ total, page, onPage, testId }: { total: number; page: number; onPage: (p: number) => void; testId: string }) {
  if (total <= PAGE_SIZE) return null;
  const last = pageCount(total) - 1, from = page * PAGE_SIZE + 1, to = Math.min(total, from + PAGE_SIZE - 1);
  return (
    <div className="flex items-center justify-between gap-2 px-1 py-1 text-xs text-neutral-400" data-testid={`${testId}-pager`}>
      <button type="button" onClick={() => onPage(page - 1)} disabled={page <= 0} className="rounded border border-neutral-700 px-2 py-0.5 text-neutral-200 disabled:opacity-40" data-testid={`${testId}-prev`} aria-label="Previous 50">‹ Prev</button>
      <span data-testid={`${testId}-range`}>{from.toLocaleString()}–{to.toLocaleString()} of {total.toLocaleString()}</span>
      <button type="button" onClick={() => onPage(page + 1)} disabled={page >= last} className="rounded border border-neutral-700 px-2 py-0.5 text-neutral-200 disabled:opacity-40" data-testid={`${testId}-next`} aria-label="Next 50">Next ›</button>
    </div>
  );
}

export default function EpisodeBrowser({ show, currentId, canPlay, onPlayEpisode, tidy, newestFirst }: EpisodeBrowserProps) {
  const [query, setQuery] = useState('');
  const [pages, setPages] = useState<Record<string, number>>({});
  const total = show.episodes.length;
  const long = total > PAGE_SIZE;
  const q = query.trim();
  const hits = useMemo(() => (q ? matchEpisodes(show.episodes, q, tidy) : []), [show, q, tidy]);
  const setPage = (key: string, n: number, size: number) => setPages((p) => ({ ...p, [key]: clampPage(n, size) }));

  const row = (e: TcEpisode) => {
    const shown = tidy ? tidyTitle(e.title) : e.title;
    return (
      <li key={e.id}><button type="button" disabled={!canPlay || e.id === currentId} onClick={() => onPlayEpisode(e.id)} title={e.title} data-testid="classic-tv-episode"
        className={`flex w-full items-start gap-2 rounded px-2 py-1 text-left ${e.id === currentId ? 'bg-neutral-800 text-neutral-100' : 'text-neutral-300 hover:bg-neutral-900 disabled:opacity-50'}`}>
        <span className="w-9 shrink-0 text-right text-xs tabular-nums text-neutral-500">{e.n}</span>
        <span className="min-w-0 flex-1 break-words" style={CLAMP2}>{shown}</span>
        {e.dur ? <span className="shrink-0 text-xs tabular-nums text-neutral-500">{fmtDur(e.dur)}</span> : null}
      </button></li>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1">
      {long && (
        <div className="flex flex-col gap-1">
          <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setPages((p) => ({ ...p, [QUERY_KEY]: 0 })); }} placeholder={`Search ${total.toLocaleString()} episodes…`} aria-label="Search episodes"
            className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-sm text-neutral-100 placeholder:text-neutral-500" data-testid="classic-tv-episode-search" />
          <p className="flex items-center justify-between text-[11px] text-neutral-500">
            <span data-testid="classic-tv-episode-count">{q ? `${hits.length.toLocaleString()} found` : `${total.toLocaleString()} episodes${newestFirst ? ' · newest first' : ''}`}</span>
            {q && <button type="button" onClick={() => setQuery('')} className="rounded border border-neutral-700 px-2 py-0.5 text-[11px] text-neutral-300 hover:text-neutral-100">Clear</button>}
          </p>
        </div>
      )}
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain pr-0.5">
        {q ? (
          <>
            <Pager total={hits.length} page={clampPage(pages[QUERY_KEY] ?? 0, hits.length)} onPage={(n) => setPage(QUERY_KEY, n, hits.length)} testId="classic-tv-hits" />
            <ol className="space-y-0.5 text-sm" data-testid="classic-tv-hit-list">{pageSlice(hits, pages[QUERY_KEY] ?? 0).map(row)}</ol>
            {!hits.length && <p className="px-2 py-2 text-sm text-amber-300">No episodes match. Try Clear.</p>}
          </>
        ) : show.seasons.map((se) => {
          const curIdx = se.episodes.findIndex((e) => e.id === currentId);
          const page = clampPage(pages[se.key] ?? (curIdx >= 0 ? pageOfIndex(curIdx) : 0), se.episodes.length);
          return (
            <details key={se.key} open={curIdx >= 0 || show.seasons.length === 1 ? true : undefined} className="rounded-md border border-neutral-800">
              <summary className="cursor-pointer px-2.5 py-1.5 text-sm text-neutral-300">{se.label} <span className="text-xs text-neutral-500">· {se.episodes.length.toLocaleString()} episodes</span></summary>
              <Pager total={se.episodes.length} page={page} onPage={(n) => setPage(se.key, n, se.episodes.length)} testId="classic-tv-season" />
              <ol className="space-y-0.5 px-1 pb-1 text-sm">{pageSlice(se.episodes, page).map(row)}</ol>
              {se.episodes.length > PAGE_SIZE && <Pager total={se.episodes.length} page={page} onPage={(n) => setPage(se.key, n, se.episodes.length)} testId="classic-tv-season-bottom" />}
            </details>
          );
        })}
      </div>
    </div>
  );
}
