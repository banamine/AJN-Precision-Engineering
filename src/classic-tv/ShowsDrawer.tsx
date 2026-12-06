// Classic TV slide-in drawer (same behaviour as the Music Wall queue): search, GENRE and SOURCE cockpit keys, the show list, and
// (after you pick a show) its seasons and episodes. Everything scrolls INSIDE the drawer, so the page itself never gets long.
import { useMemo, type Dispatch, type SetStateAction } from 'react';
import GenreDrawer from '../music-wall/GenreDrawer';
import { CLASSIC_TV_GENRES } from '../shared/genres';
import { archiveInfo, countText, linkForClassic, showHash } from '../shows/crossRef';
import { filterShows, genreCounts, genreOfShow, searching, sourceCounts, type DrawerFilter } from './drawerFilter';
import type { TcShow } from './types';

const fmtDur = (s: number) => { if (!s) return ''; const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`; };

export interface ShowsDrawerProps {
  shows: TcShow[]; filter: DrawerFilter; setFilter: Dispatch<SetStateAction<DrawerFilter>>;
  detailId: string | null; setDetailId: (id: string | null) => void;
  currentId: string | null; currentShowId: string | null; canPlay: boolean; resumable: Record<string, string>;
  onPlayShow: (s: TcShow) => void; onPlayEpisode: (id: string) => void;
}

export default function ShowsDrawer(p: ShowsDrawerProps) {
  const { shows, filter, setFilter } = p;
  const found = searching(filter);
  const list = useMemo(() => filterShows(shows, filter), [shows, filter]);
  const genres = useMemo(() => genreCounts(shows, filter.source, CLASSIC_TV_GENRES) as [string, number][], [shows, filter.source]);
  const sources = useMemo(() => sourceCounts(shows, filter.genre) as [string, number][], [shows, filter.genre]);
  const detail = p.detailId ? shows.find((s) => s.id === p.detailId) : undefined;
  const active = filter.genre !== 'All' || filter.source !== 'All' || found;

  if (detail) {
    const x = linkForClassic(detail.id);
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-2" data-testid="classic-tv-episodes">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => p.setDetailId(null)} className="ck-key ck-key--sm" data-testid="classic-tv-back">‹ SHOWS</button>
          <button type="button" onClick={() => p.onPlayShow(detail)} disabled={!p.canPlay} className="ck-key ck-key--sm ml-auto disabled:opacity-40">{p.resumable[detail.id] ? 'RESUME' : 'PLAY'}</button>
        </div>
        <div>
          <p className="break-words text-base font-semibold text-neutral-100">{detail.title}{p.currentShowId === detail.id && <span className="ml-2 text-xs font-normal text-neutral-400">on now</span>}</p>
          <p className="text-xs text-neutral-500">{genreOfShow(detail)} · {detail.source} · {detail.episodes.length} episodes</p>
          {x && x.archiveIds.map((aid) => { const a = archiveInfo(aid); if (!a) return null;
            return <a key={aid} href={showHash('shows', aid)} data-testid="classic-tv-also-archive" className="mt-1 mr-1 inline-block rounded border border-neutral-700 px-2 py-0.5 text-[11px] text-neutral-300 hover:text-white" title="The same show in Shows (Archive.org)">Also in Shows: {a.title} · {countText(a.episodes)}</a>; })}
        </div>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain pr-0.5">
          {detail.seasons.map((se) => {
            const hasCur = se.episodes.some((e) => e.id === p.currentId);
            return (
              <details key={se.key} open={hasCur || detail.seasons.length === 1 ? true : undefined} className="rounded-md border border-neutral-800">
                <summary className="cursor-pointer px-2.5 py-1.5 text-sm text-neutral-300">{se.label} <span className="text-xs text-neutral-500">· {se.episodes.length} episodes</span></summary>
                <ol className="space-y-0.5 px-1 pb-1 text-sm">
                  {se.episodes.map((e) => (
                    <li key={e.id}><button type="button" disabled={!p.canPlay || e.id === p.currentId} onClick={() => p.onPlayEpisode(e.id)}
                      className={`w-full truncate rounded px-2 py-1 text-left ${e.id === p.currentId ? 'bg-neutral-800 text-neutral-100' : 'text-neutral-300 hover:bg-neutral-900 disabled:opacity-50'}`}>{e.n}. {e.title}{e.dur ? ` · ${fmtDur(e.dur)}` : ''}</button></li>
                  ))}
                </ol>
              </details>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2" data-testid="classic-tv-drawer">
      <input type="search" value={filter.query} onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))} placeholder="Search all shows…" aria-label="Search shows"
        className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-sm text-neutral-100 placeholder:text-neutral-500" data-testid="classic-tv-search" />
      <GenreDrawer name="GENRE" genre={filter.genre} items={genres} onPick={(g) => setFilter((f) => ({ ...f, genre: g }))} />
      <GenreDrawer name="SOURCE" genre={filter.source} items={sources} onPick={(s) => setFilter((f) => ({ ...f, source: s }))} />
      <p className="flex items-center justify-between text-[11px] text-neutral-500">
        <span>{found ? `${list.length} found in all shows` : `${list.length} shows`}</span>
        {active && <button type="button" onClick={() => setFilter({ genre: 'All', source: 'All', query: '' })} className="rounded border border-neutral-700 px-2 py-0.5 text-[11px] text-neutral-300 hover:text-neutral-100">Clear</button>}
      </p>
      <ol className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain text-sm" data-testid="classic-tv-show-list">
        {list.map((s) => (
          <li key={s.id}><button type="button" onClick={() => { p.setDetailId(s.id); if (p.canPlay) p.onPlayShow(s); }}
            className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left ${p.currentShowId === s.id ? 'bg-neutral-800 text-neutral-100' : 'text-neutral-300 hover:bg-neutral-900'}`}>
            <span className="min-w-0"><span className="block truncate">{s.title}</span>{found && <span className="block truncate text-[11px] text-neutral-500">{genreOfShow(s)} · {s.source}</span>}</span>
            <span className="shrink-0 text-xs text-neutral-500">{s.episodes.length}</span>
          </button></li>
        ))}
        {!list.length && <li className="px-2 py-2 text-sm text-amber-300">No shows match. Try Clear.</li>}
      </ol>
    </div>
  );
}
