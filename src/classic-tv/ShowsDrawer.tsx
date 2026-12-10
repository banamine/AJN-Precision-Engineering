// Classic TV slide-in drawer (same behaviour as the Music Wall queue): search, GENRE and SOURCE cockpit keys, the show list, and
// (after you pick a show) its seasons and episodes. Everything scrolls INSIDE the drawer, so the page itself never gets long.
import { useMemo, type Dispatch, type SetStateAction } from 'react';
import GenreDrawer from '../music-wall/GenreDrawer';
import { CLASSIC_TV_GENRES } from '../shared/genres';
import { archiveInfo, countText, linkForClassic, showHash } from '../shows/crossRef';
import EpisodeBrowser from './EpisodeBrowser';
import { matchEpisodes, PAGE_SIZE, tidyTitle } from './episodeTitles';
import { filterShows, genreCounts, genreOfShow, searching, sourceCounts, type DrawerFilter } from './drawerFilter';
import type { TcShow } from './types';

const fmtDur = (s: number) => { if (!s) return ''; const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`; };

export interface ShowsDrawerProps {
  shows: TcShow[]; filter: DrawerFilter; setFilter: Dispatch<SetStateAction<DrawerFilter>>;
  detailId: string | null; setDetailId: (id: string | null) => void;
  currentId: string | null; currentShowId: string | null; canPlay: boolean; resumable: Record<string, string>;
  onPlayShow: (s: TcShow) => void; onPlayEpisode: (id: string) => void;
  /** Podcasters: show the shows under a person header (source name -> person; a source not listed is its own person). Off = the normal GENRE / SOURCE drawer. */
  people?: Record<string, string>; tidy?: boolean; newestFirst?: boolean; notes?: string[];
}

export default function ShowsDrawer(p: ShowsDrawerProps) {
  const { shows, filter, setFilter } = p;
  const found = searching(filter);
  const list = useMemo(() => filterShows(shows, filter), [shows, filter]);
  const genres = useMemo(() => genreCounts(shows, filter.source, CLASSIC_TV_GENRES) as [string, number][], [shows, filter.source]);
  const sources = useMemo(() => sourceCounts(shows, filter.genre) as [string, number][], [shows, filter.genre]);
  const detail = p.detailId ? shows.find((s) => s.id === p.detailId) : undefined;
  const grouped = !!p.people;
  const personOf = (s: TcShow) => p.people?.[s.source] ?? s.source;
  const groups = useMemo(() => { const m = new Map<string, TcShow[]>(); for (const s of shows) { const k = p.people?.[s.source] ?? s.source; m.set(k, [...(m.get(k) ?? []), s]); } return [...m.entries()]; }, [shows, p.people]);
  const hits = useMemo(() => (grouped && found ? shows.flatMap((s) => matchEpisodes(s.episodes, filter.query, !!p.tidy)) : []), [grouped, found, shows, filter.query, p.tidy]);
  const active = filter.genre !== 'All' || filter.source !== 'All' || found;

  const showRow = (s: TcShow) => (
    <li key={s.id}><button type="button" onClick={() => { p.setDetailId(s.id); if (p.canPlay) p.onPlayShow(s); }} data-testid="classic-tv-show"
      className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left ${p.currentShowId === s.id ? 'bg-neutral-800 text-neutral-100' : 'text-neutral-300 hover:bg-neutral-900'}`}>
      <span className="min-w-0"><span className="block truncate">{s.title}</span>{found && <span className="block truncate text-[11px] text-neutral-500">{grouped ? personOf(s) : `${genreOfShow(s)} · ${s.source}`}</span>}</span>
      <span className="shrink-0 text-xs text-neutral-500">{s.episodes.length.toLocaleString()}</span>
    </button></li>
  );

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
          <p className="text-xs text-neutral-500">{grouped ? personOf(detail) : `${genreOfShow(detail)} · ${detail.source}`} · {detail.episodes.length.toLocaleString()} episodes</p>
          {x && x.archiveIds.map((aid) => { const a = archiveInfo(aid); if (!a) return null;
            return <a key={aid} href={showHash('shows', aid)} data-testid="classic-tv-also-archive" className="mt-1 mr-1 inline-block rounded border border-neutral-700 px-2 py-0.5 text-[11px] text-neutral-300 hover:text-white" title="The same show in Shows (Archive.org)">Also in Shows: {a.title} · {countText(a.episodes)}</a>; })}
        </div>
        <EpisodeBrowser key={detail.id} show={detail} currentId={p.currentId} canPlay={p.canPlay} onPlayEpisode={p.onPlayEpisode} tidy={!!p.tidy} newestFirst={!!p.newestFirst} />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2" data-testid="classic-tv-drawer">
      <input type="search" value={filter.query} onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))} placeholder={grouped ? 'Search shows and episodes…' : 'Search all shows…'} aria-label="Search shows"
        className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-sm text-neutral-100 placeholder:text-neutral-500" data-testid="classic-tv-search" />
      {!grouped && <GenreDrawer name="GENRE" genre={filter.genre} items={genres} onPick={(g) => setFilter((f) => ({ ...f, genre: g }))} />}
      {!grouped && <GenreDrawer name="SOURCE" genre={filter.source} items={sources} onPick={(s) => setFilter((f) => ({ ...f, source: s }))} />}
      <p className="flex items-center justify-between text-[11px] text-neutral-500">
        <span>{found ? `${list.length} found in all shows` : `${list.length} shows`}</span>
        {active && <button type="button" onClick={() => setFilter({ genre: 'All', source: 'All', query: '' })} className="rounded border border-neutral-700 px-2 py-0.5 text-[11px] text-neutral-300 hover:text-neutral-100">Clear</button>}
      </p>
      {p.notes?.map((n) => <p key={n} role="status" className="text-[11px] text-amber-300" data-testid="classic-tv-note">{n}</p>)}
      {grouped && !found ? (
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain text-sm" data-testid="classic-tv-show-list">
          {groups.map(([person, rows], gi) => (
            <details key={person} open={rows.some((s) => s.id === p.currentShowId) || (!p.currentShowId && gi === 0) ? true : undefined} className="rounded-md border border-neutral-800" data-testid="classic-tv-person">
              <summary className="cursor-pointer px-2.5 py-1.5 text-neutral-200">{person} <span className="text-xs text-neutral-500">· {rows.length} {rows.length === 1 ? 'show' : 'shows'} · {rows.reduce((n, s) => n + s.episodes.length, 0).toLocaleString()} episodes</span></summary>
              <ol className="space-y-0.5 px-1 pb-1">{rows.map((s) => showRow(s))}</ol>
            </details>
          ))}
        </div>
      ) : (
      <ol className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain text-sm" data-testid="classic-tv-show-list">
        {list.map((s) => (
          showRow(s)
        ))}
        {!list.length && <li className="px-2 py-2 text-sm text-amber-300">No shows match. Try Clear.</li>}
      </ol>
      )}
      {grouped && found && hits.length > 0 && (
        <div className="min-h-0 max-h-[55%] overflow-y-auto overscroll-contain border-t border-neutral-800 pt-1" data-testid="classic-tv-episode-hits">
          <p className="px-2 pb-1 text-[11px] text-neutral-500">{hits.length.toLocaleString()} episodes{hits.length > PAGE_SIZE ? ` (first ${PAGE_SIZE} shown, add a word to narrow)` : ''}</p>
          <ol className="space-y-0.5 text-sm">{hits.slice(0, PAGE_SIZE).map((e) => (
            <li key={e.id}><button type="button" disabled={!p.canPlay || e.id === p.currentId} onClick={() => { p.setDetailId(e.showId); p.onPlayEpisode(e.id); }} title={e.title}
              className="w-full rounded px-2 py-1 text-left text-neutral-300 hover:bg-neutral-900 disabled:opacity-50"><span className="block break-words" style={{ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden' }}>{p.tidy ? tidyTitle(e.title) : e.title}</span><span className="block truncate text-[11px] text-neutral-500">{e.showTitle}</span></button></li>
          ))}</ol>
        </div>
      )}
    </div>
  );
}
