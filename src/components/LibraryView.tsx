import { useEffect, useMemo, useState } from 'react';
import { startShowQueue } from '../utils/showQueue';
import { FolderArchive, Search, Play, FileVideo, FileAudio, Clock, Star, ChevronLeft, ChevronRight, ChevronDown, Tv } from 'lucide-react';
import type { PlayProgramCallback } from '../types';
import { loadFavorites, saveFavorites } from '../utils/favoritesStore';
import { Thumb } from './Thumb';
import { SearchScopeStrip } from './SearchScopeStrip';
import { useSharedSearch } from '../hooks/useSharedSearch';
import { GENRE_THESAURUS, resolveGenres, genresByPrefix, type Genre } from '../search/genreThesaurus';
import { suggest, highlightParts, nextActiveIndex, normalizeQuery, foldText, SUGGEST_MIN_CHARS } from '../utils/suggest';

interface LibraryViewProps { onPlayProgram: PlayProgramCallback }

type Item = {
  type: 'item'; id: string; identifier: string; title: string; description?: string; categoryIds: string[]; mediaType: 'video' | 'audio';
  year?: number; decade?: number; path: string; format: string; dur: number; durSrc: string; durEst: boolean;
  availability: string; channelId?: string; guideId?: string; programId?: string; sourceId?: string; assetId?: string;
  originalCreator?: string; itemSizeBytes?: number | null; fileSizeBytes?: number | null; licenseUrl?: string | null;
  rightsStatus?: 'LISTED' | 'UNKNOWN'; rightsReview?: string; archiveDetailsUrl?: string; showId?: string; showLabel?: string; technicalStatus?: string;
   kindBadge?: string; sourceFile?: string; airDate?: string; episodeNumber?: number; subtitle?: string;
  parts?: SeriesFile[]; alternates?: SeriesFile[];
};
type SeriesFile = { id: string; identifier: string; file: string; path: string; durationSeconds: number; bytes: number; part?: { number: number; total: number; variant?: 'a' | 'b' } | null };
type SeriesEpisode = Item & { episodeTitle: string; season?: number; episode?: number; airDate?: string; episodeNumber?: number };
type Series = {
  type: 'series'; id: string; groupKey: string; title: string; categoryIds: string[]; mediaType: 'video' | 'audio';
  episodeCount: number; episodes: SeriesEpisode[];
  groupingMethod?: 'separator-title' | 'air-date-episode';
  years?: Array<{ year: number; count: number }>;
  poster?: { identifier: string; path: string };
};
type LibraryResult = Item | Series;
type HeatCat = { categoryId: string; label: string; mediaType: string; total: number; decades: Array<{ decade: number; count: number }> };
type ShowOption = { id: string; label: string };
type Page = { page: number; totalPages: number; totalItems: number; rawCount?: number; uniqueCount?: number; groupCount?: number; items: LibraryResult[] };

const PAGE_SIZE = 24;
/** Per-letter filtering: the grid refetches this soon after the last keystroke (was 300 ms; stale requests are aborted). */
const SEARCH_DEBOUNCE_MS = 120;
const fmtDur = (s: number, est: boolean) => !(s > 0) ? '' : `${est ? '~' : ''}${s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : `${Math.max(1, Math.round(s / 60))} min`}`;
const decadeLabel = (d: number) => (d === 0 ? 'Undated' : `${d}s`);

/** Library: categories and decade counts come from the server index; items arrive one page at a time. */
export function LibraryView({ onPlayProgram }: LibraryViewProps) {
  const [heat, setHeat] = useState<HeatCat[] | null>(null);
  const [heatAllTotal, setHeatAllTotal] = useState<number | null>(null);
  const [nker150Shows, setNker150Shows] = useState<ShowOption[]>([]);
  const [heatError, setHeatError] = useState<string | null>(null);
  // Opened from a shortcut (e.g. Home's "Apollo Mission Archive"): start on that category once.
  const [category, setCategory] = useState<string>(() => { try { const c = sessionStorage.getItem('ajn.library.open') ?? ''; sessionStorage.removeItem('ajn.library.open'); return c; } catch { return ''; } });
  const [showId, setShowId] = useState('');
  const [decade, setDecade] = useState<number | null>(null);
  const [query, setQuery] = useSharedSearch();
  const [debounced, setDebounced] = useState(() => query.trim());
  const [searchFocused, setSearchFocused] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(() => loadFavorites());
  const [showFavorites, setShowFavorites] = useState(false);
  const [catsOpen, setCatsOpen] = useState(false); // phones: the category chips live in a drawer; md+ always shows them
  const [sort, setSort] = useState<'' | 'name' | 'added' | 'genre'>(() => { try { const v = localStorage.getItem('ajn.library.sort'); return v === 'name' || v === 'added' || v === 'genre' ? v : ''; } catch { return ''; } });
  const [openSeries, setOpenSeries] = useState<Set<string>>(() => new Set());
  const [openTracks, setOpenTracks] = useState<Set<string>>(() => new Set());

  useEffect(() => { saveFavorites(favoriteIds); }, [favoriteIds]);
  useEffect(() => { const t = setTimeout(() => setDebounced(query.trim()), SEARCH_DEBOUNCE_MS); return () => clearTimeout(t); }, [query]);
  useEffect(() => { try { localStorage.setItem('ajn.library.sort', sort); } catch { /* storage unavailable: the choice just won't persist */ } }, [sort]);
  useEffect(() => { setPage(1); }, [category, showId, decade, debounced, showFavorites, sort]);

  useEffect(() => {
    const ctrl = new AbortController();
    fetch('/api/library/heatmap', { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => { setHeat(d.categories); setHeatAllTotal(typeof d.allTotal === 'number' ? d.allTotal : null); setNker150Shows(d.nker150Shows ?? []); })
      .catch((e) => { if (e.name !== 'AbortError') setHeatError(e.message); });
    return () => ctrl.abort();
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    const p = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    if (showFavorites) p.set('ids', [...favoriteIds].join(','));
    else {
      if (category) p.set('category', category);
      if (showId && category === 'nker150-special') p.set('showId', showId);
      if (decade !== null) p.set('decade', String(decade));
      if (debounced) p.set('q', debounced);
    }
    if (sort) p.set('sort', sort);
    if (showFavorites && favoriteIds.size === 0) { setData({ page: 1, totalPages: 1, totalItems: 0, items: [] }); return; }
    setLoading(true); setLoadError(null);
    fetch(`/api/library/items?${p}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => { setData(d); setLoading(false); })
      .catch((e) => { if (e.name !== 'AbortError') { setData(null); setLoadError(e?.message || 'request failed'); setLoading(false); } });
    return () => ctrl.abort();
    // favorites only matter for the Favorites view
  }, [page, category, showId, decade, debounced, showFavorites, showFavorites ? favoriteIds : null, retryTick, sort]);

  const cat = useMemo(() => heat?.find((c) => c.categoryId === category) ?? null, [heat, category]);
  // Prefer the server's grouped total (matches the grid); the category sum double-counts records that sit in several categories.
  const allTotal = useMemo(() => heatAllTotal ?? (heat ? heat.reduce((n, c) => n + c.total, 0) : 0), [heat, heatAllTotal]);
  const maxDecade = Math.max(1, ...(cat?.decades.map((d) => d.count) ?? [1]));

  // Typeahead: genre rows first (with the live count once the result for exactly this text is in), then titles from the loaded page.
  const typed = query.trim();
  const genreRows = useMemo(() => {
    if (normalizeQuery(typed).length < SUGGEST_MIN_CHARS) return [] as Array<{ genre: Genre; exact: boolean }>;
    const exact = resolveGenres(typed); const seen = new Set(exact.map((g) => g.id));
    return [...exact.map((genre) => ({ genre, exact: true })), ...genresByPrefix(typed).filter((g) => !seen.has(g.id)).map((genre) => ({ genre, exact: false }))].slice(0, 3);
  }, [typed]);
  const titleRows = useMemo(() => suggest(typed, (data?.items ?? []).map((r) => ({ text: r.title }))), [typed, data]);
  const genreCount = !loading && data && debounced === typed ? data.totalItems : undefined;
  const optionList = [...genreRows.map((g) => ({ kind: 'genre' as const, text: g.exact ? typed : (g.genre.aliases.find((al) => foldText(al).startsWith(normalizeQuery(typed))) ?? g.genre.aliases[0]), genre: g.genre, exact: g.exact })), ...titleRows.map((t) => ({ kind: 'title' as const, text: t.text }))];
  const showSuggest = searchFocused && optionList.length > 0;
  // Ghost completion: the best title that starts with what was typed, else the first genre word that does.
  const ghostFull = useMemo(() => {
    const q = normalizeQuery(typed); if (q.length < SUGGEST_MIN_CHARS || typed !== query) return '';
    const t = titleRows.find((r) => foldText(r.text).startsWith(q));
    const a = GENRE_THESAURUS.flatMap((g) => g.aliases).find((al) => foldText(al).startsWith(q) && foldText(al) !== q);
    const full = t?.text ?? a ?? '';
    return full && foldText(full).length === full.length ? full : '';
  }, [typed, query, titleRows]);
  const ghostRest = ghostFull ? ghostFull.slice(query.length) : '';
  const pickSuggestion = (text: string) => { setQuery(text); setActiveSuggestion(-1); setSearchFocused(false); };

  const toggleFavorite = (id: string) => setFavoriteIds((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const play = (it: Item) => {
    const tracks = it.parts ?? [];
    const isCatalog = it.categoryIds.some((c) => c === 'concerts' || c === 'fm-broadcasts' || c === 'music-albums');
    if (isCatalog && tracks.length > 1) {
      const items = tracks.map((t, i) => ({ src: t.path, mediaType: 'audio' as const, programId: t.id, title: `${it.title} · ${i + 1}/${tracks.length}`, partNo: i + 1, totalParts: tracks.length }));
      const first = startShowQueue({ mode: 'audio', items, missingHours: [], singleFile: false, playable: true }, it.title);
      if (first) { onPlayProgram(first.src, first.title, it.title, 'audio', `library-${it.categoryIds[0]}`, 'library', first.programId); return; }
    }
    playOne(it);
  };
  const playOne = (it: Item) => onPlayProgram(it.path, it.title, it.description ?? it.identifier, it.mediaType, it.channelId ?? `library-${it.categoryIds[0]}`, it.guideId ?? 'library', it.programId ?? it.id, it.sourceId, it.assetId);
  const trackName = (f: string) => (f.split('/').pop() ?? f).replace(/\.[a-z0-9]{2,4}$/i, '').replace(/_/g, ' ');
  const playTrack = (it: Item, from: number) => {
    const tracks = it.parts ?? [];
    const items = tracks.slice(from).map((t, j) => ({ src: t.path, mediaType: 'audio' as const, programId: t.id, title: `${trackName(t.file)} · ${from + j + 1}/${tracks.length}`, partNo: from + j + 1, totalParts: tracks.length }));
    const first = startShowQueue({ mode: 'audio', items, missingHours: [], singleFile: false, playable: true }, it.title);
    if (first) onPlayProgram(first.src, first.title, it.title, 'audio', `library-${it.categoryIds[0]}`, 'library', first.programId);
  };
  const toggleTracks = (id: string) => setOpenTracks((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleSeries = (id: string) => setOpenSeries((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="space-y-6 pb-16">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-neutral-800 pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"><FolderArchive className="h-4 w-4" /></div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-neutral-50">Media Archive Library</h1>
          </div>
          <p className="text-xs text-neutral-400">Films, shows, radio and audiobooks from the Internet Archive — each with a checked, playable file.</p>
        </div>
        <div className="w-full sm:w-72">
          <div className="relative rounded-xl bg-neutral-900/90">
            <Search className="absolute left-3 top-2.5 z-10 h-4 w-4 text-neutral-500" aria-hidden="true" />
            {ghostRest && (
              <div aria-hidden="true" data-testid="library-ghost" className="pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre rounded-xl border border-transparent pl-9 pr-3.5 text-xs">
                <span className="invisible">{query}</span><span className="text-neutral-500">{ghostRest}</span>
              </div>
            )}
            <input type="search" id="library-filter-input" role="combobox" autoComplete="off" value={query} aria-label="Search the library"
              aria-expanded={showSuggest} aria-controls="library-suggest-list" aria-autocomplete="both"
              aria-activedescendant={showSuggest && activeSuggestion >= 0 ? `library-suggest-${activeSuggestion}` : undefined}
              onChange={(e) => { setQuery(e.target.value); setActiveSuggestion(-1); }}
              onFocus={() => setSearchFocused(true)} onBlur={() => { setSearchFocused(false); setActiveSuggestion(-1); }}
              onKeyDown={(e) => {
                const el = e.currentTarget;
                if ((e.key === 'Tab' || e.key === 'ArrowRight') && ghostRest && el.selectionStart === el.value.length) { e.preventDefault(); setQuery(ghostFull); return; }
                if (!showSuggest) return;
                const next = nextActiveIndex(e.key, activeSuggestion, optionList.length);
                if (next !== null) { e.preventDefault(); setActiveSuggestion(next); return; }
                if (e.key === 'Enter' && activeSuggestion >= 0) { e.preventDefault(); pickSuggestion(optionList[activeSuggestion].text); }
                else if (e.key === 'Escape') { e.preventDefault(); setSearchFocused(false); setActiveSuggestion(-1); }
              }}
              placeholder="Search the library…"
              className="[&::-webkit-search-cancel-button]:appearance-none relative w-full rounded-xl border border-neutral-800 bg-transparent pl-9 pr-3.5 py-2 text-xs text-neutral-100 placeholder-neutral-500 focus:border-[var(--ajn-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--ajn-accent)]" />
            {showSuggest && (
              <div id="library-suggest-list" role="listbox" aria-label="Library suggestions" data-testid="library-suggest-dropdown"
                className="absolute left-0 right-0 top-full z-50 mt-1 max-h-72 overflow-auto rounded-xl border border-neutral-700 bg-neutral-950/98 p-1 shadow-xl backdrop-blur-md">
                {optionList.map((o, i) => (
                  <div key={`${o.kind}-${o.text}`} id={`library-suggest-${i}`} role="option" aria-selected={i === activeSuggestion} data-testid={o.kind === 'genre' ? 'library-suggest-genre' : 'library-suggest-title'}
                    onMouseDown={(e) => e.preventDefault()} onClick={() => pickSuggestion(o.text)}
                    className={`cursor-pointer rounded-lg px-3 py-2 text-xs ${i === activeSuggestion ? 'bg-neutral-800 text-white' : 'text-neutral-300 hover:bg-neutral-900'}`}>
                    {o.kind === 'genre'
                      ? <span><span className="mr-1.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-300">Genre</span>{o.genre.label}{o.exact && genreCount !== undefined ? <span className="ml-1.5 text-neutral-500">({genreCount} {genreCount === 1 ? 'result' : 'results'})</span> : null}</span>
                      : highlightParts(o.text, typed).map((part, k) => part.match ? <mark key={k} className="bg-transparent font-bold text-emerald-300">{part.text}</mark> : <span key={k}>{part.text}</span>)}
                  </div>
                ))}
              </div>
            )}
          </div>
          <SearchScopeStrip active="library" />
        </div>
      </div>

      {heatError && <p role="alert" className="text-xs text-red-400">Library index unavailable ({heatError}).</p>}

      <button type="button" aria-expanded={catsOpen} aria-controls="lib-cat-drawer" onClick={() => setCatsOpen((v) => !v)} data-testid="lib-cat-toggle"
        className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-neutral-800 bg-neutral-900/60 px-4 text-xs font-medium text-neutral-200 md:hidden">
        <span className="min-w-0 truncate">Category: {showFavorites ? 'Favorites' : cat ? cat.label : 'All'}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${catsOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      <div id="lib-cat-drawer" className={`${catsOpen ? 'flex' : 'hidden'} flex-wrap items-center gap-2 md:flex`}>
        <button type="button" id="lib-cat-btn-all" onClick={() => { setCategory(''); setShowId(''); setDecade(null); setShowFavorites(false); setCatsOpen(false); }}
          className={`rounded-full px-4 py-1.5 text-xs font-medium ${!category && !showFavorites ? 'bg-emerald-500 text-neutral-950 font-semibold' : 'border border-neutral-800 bg-neutral-900/60 text-neutral-400 hover:text-neutral-200'}`}>
          All {heat ? `(${allTotal.toLocaleString('en-US')})` : ''}
        </button>
        {heat?.map((c) => (
          <button key={c.categoryId} type="button" id={`lib-cat-btn-${c.categoryId}`} disabled={c.total === 0}
            onClick={() => { setCategory(c.categoryId); setShowId(''); setDecade(null); setShowFavorites(false); setCatsOpen(false); }}
            className={`rounded-full px-4 py-1.5 text-xs font-medium disabled:opacity-60 ${category === c.categoryId && !showFavorites ? 'bg-emerald-500 text-neutral-950 font-semibold' : 'border border-neutral-800 bg-neutral-900/60 text-neutral-400 hover:text-neutral-200'}`}>
            {c.categoryId === 'soaps' && <Tv className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />}{c.label} ({c.total.toLocaleString('en-US')})
          </button>
        ))}
        <button type="button" id="lib-favorites-btn" aria-pressed={showFavorites} onClick={() => { setShowFavorites((v) => !v); setCatsOpen(false); }}
          className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium ${showFavorites ? 'bg-amber-400 text-neutral-950 font-semibold' : 'border border-neutral-800 bg-neutral-900/60 text-neutral-400 hover:text-neutral-200'}`}>
          <Star className={`h-3.5 w-3.5 ${showFavorites ? 'fill-current' : ''}`} aria-hidden="true" /> Favorites ({favoriteIds.size})
        </button>
      </div>

      {category === 'nker150-special' && nker150Shows.length > 0 && (
        <label className="flex max-w-sm flex-col gap-1 text-xs text-neutral-400">
          Show
          <select value={showId} onChange={(e) => setShowId(e.target.value)} aria-label="Filter nker150 collection by show"
            className="rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-2 text-neutral-100 focus:border-[var(--ajn-accent)] focus:outline-none">
            <option value="">All verified shows</option>
            {nker150Shows.map((show) => <option key={show.id} value={show.id}>{show.label}</option>)}
          </select>
        </label>
      )}

      {cat && !showFavorites && cat.decades.length > 0 && (
        <div className="space-y-1.5" data-testid="decade-strip">
          <div className="flex items-center justify-between text-[11px] text-neutral-500"><span>Items per decade — pick one to narrow the list</span>
            {decade !== null && <button type="button" onClick={() => setDecade(null)} className="text-emerald-400 hover:underline">Show all decades</button>}</div>
          <div className="flex flex-wrap gap-1.5">
            {cat.decades.map((d) => (
              <button key={d.decade} type="button" onClick={() => setDecade(decade === d.decade ? null : d.decade)} aria-pressed={decade === d.decade}
                title={`${decadeLabel(d.decade)}: ${d.count} items`}
                className={`relative overflow-hidden rounded-md border px-2.5 py-1 text-[11px] ${decade === d.decade ? 'border-emerald-400 text-emerald-200' : 'border-neutral-800 text-neutral-300 hover:border-neutral-600'}`}>
                <span aria-hidden="true" className="absolute inset-0 bg-emerald-500" style={{ opacity: 0.08 + 0.4 * (d.count / maxDecade) }} />
                <span className="relative">{decadeLabel(d.decade)} · {d.count}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-[11px] text-neutral-500">
        <span aria-live="polite">{loading ? 'Loading…' : data ? `${data.totalItems.toLocaleString('en-US')} ${data.totalItems === 1 ? 'item' : 'items'}` : ''}</span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <label className="flex items-center gap-1.5">
            <span>Sort by</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort library items" data-testid="library-sort"
              className="rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1 text-[11px] text-neutral-200 focus:outline-none focus:ring-1 focus:ring-emerald-500">
              <option value="">{debounced ? 'Best match' : 'Default'}</option>
              <option value="name">Name (A–Z)</option>
              <option value="added">Date added (newest)</option>
              <option value="genre">Genre</option>
            </select>
          </label>
          {data && data.totalPages > 1 && <Pager page={data.page} total={data.totalPages} onPage={setPage} />}
        </div>
      </div>

      {loadError && !loading && (
        <div role="alert" data-testid="library-load-error" className="rounded-xl border border-red-900/60 bg-red-950/30 p-6 text-center space-y-2">
          <h3 className="text-sm font-medium text-red-300">The library could not be loaded ({loadError}).</h3>
          <p className="text-xs text-neutral-400">This is a connection or server problem, not an empty result.</p>
          <button type="button" id="library-retry-btn" onClick={() => setRetryTick((n) => n + 1)} className="mt-1 rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-xs text-neutral-200 hover:bg-neutral-700">Try again</button>
        </div>
      )}

      {data && data.items.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.items.map((item) => {
            if (item.type === 'series') {
              const open = openSeries.has(item.id);
              const isAudio = item.mediaType === 'audio';
              return (
                <div key={item.id} className="group flex flex-col rounded-xl border border-neutral-800 bg-neutral-900/50 p-4 transition hover:border-neutral-700 hover:bg-neutral-900">
                  <button type="button" onClick={() => toggleSeries(item.id)} aria-expanded={open} className="w-full text-left">
                      <Thumb className="mb-3 aspect-video w-full rounded-lg text-lg" title={item.title} showUnavailableLabel={item.categoryIds.includes('soaps')} input={{ identifier: item.poster?.identifier ?? item.episodes[0]?.identifier, path: item.poster?.path ?? item.episodes[0]?.path, category: item.categoryIds[0], mediaType: item.mediaType }} />
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">{isAudio ? <FileAudio className="h-3.5 w-3.5" /> : <FileVideo className="h-3.5 w-3.5" />}{isAudio ? 'Audio' : 'Series'}</span>
                      <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </div>
                    <h2 className="mt-2 text-sm font-semibold text-neutral-100 line-clamp-2">{item.title}</h2>
                    <p className="mt-1 text-xs text-emerald-400">Episodes: {item.episodeCount}</p>
                  </button>
                  {open && (item.groupingMethod === 'air-date-episode' ? (
                    <AllMyChildrenSeries groupKey={item.groupKey} years={item.years ?? []} query={debounced} play={play} />
                  ) : <div className="mt-3 space-y-2 border-t border-neutral-800 pt-3">
                    {item.episodes.map((ep) => (
                      <div key={ep.identifier} className="flex items-center justify-between gap-3 rounded-lg bg-neutral-950/60 p-2.5">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-neutral-200">{ep.episodeTitle}</div>
                          <div className="text-[10px] text-neutral-500">{ep.year ?? 'Archive'}{ep.availability === 'verified' ? ' · checked' : ''}</div>
                        </div>
                        <button type="button" id={`play-lib-episode-${ep.id}`} onClick={() => play(ep)} className="shrink-0 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500">
                          <Play className="mr-1 inline h-3 w-3 fill-current" />{isAudio ? 'Listen' : 'Watch'}
                        </button>
                      </div>
                    ))}
                  </div>)}
                </div>
              );
            }
            const isAudio = item.mediaType === 'audio';
            const fav = favoriteIds.has(item.id);
            return (
              <div key={item.id} className="group flex flex-col justify-between rounded-xl border border-neutral-800 bg-neutral-900/50 p-4 transition hover:border-neutral-700 hover:bg-neutral-900">
                <div className="space-y-2">
                  <div className="relative mb-1">
                    <Thumb className="aspect-video w-full rounded-lg text-lg" title={item.title} showUnavailableLabel={item.categoryIds.includes('soaps')} input={{ identifier: item.identifier, path: item.path, category: item.categoryIds[0], mediaType: item.mediaType, channelId: item.channelId, guideId: item.guideId }} />
                    <button type="button" aria-label={`${isAudio ? 'Listen to' : 'Watch'} ${item.title}`} onClick={() => play(item)} className="absolute inset-0 flex cursor-pointer items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)]"><span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/60 ring-1 ring-white/30"><Play className="ml-0.5 h-5 w-5 fill-white text-white" /></span></button>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">{item.categoryIds.includes('soaps') ? <Tv className="h-3.5 w-3.5" /> : isAudio ? <FileAudio className="h-3.5 w-3.5" /> : <FileVideo className="h-3.5 w-3.5" />}{item.kindBadge ?? (isAudio ? 'Audio' : 'Video')}{item.format && item.format !== 'none' ? ` · ${item.format}` : ''}</span>
                    <span className="flex items-center gap-1">
                      <span className="rounded bg-neutral-800 px-2 py-0.5 font-mono text-[10px] text-neutral-300">{item.year ?? 'Archive'}</span>
                      <button type="button" id={`favorite-lib-item-${item.id}`} aria-pressed={fav} aria-label={fav ? `Remove ${item.title} from favorites` : `Add ${item.title} to favorites`} onClick={() => toggleFavorite(item.id)} className="rounded-md p-1 text-neutral-500 hover:bg-neutral-800 hover:text-amber-400">
                        <Star className={`h-4 w-4 ${fav ? 'fill-current text-amber-400' : ''}`} aria-hidden="true" />
                      </button>
                    </span>
                  </div>
                  <h2 className="text-sm font-semibold text-neutral-100 line-clamp-2"><button type="button" onClick={() => play(item)} className="cursor-pointer text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)]">{item.title}</button></h2>
                  {item.description && <p className="text-xs text-neutral-400 line-clamp-3 leading-relaxed">{item.description}</p>}
                  {item.categoryIds.includes('music-albums') && (item.parts?.length ?? 0) > 1 && (
                    <div>
                      <button type="button" aria-expanded={openTracks.has(item.id)} onClick={() => toggleTracks(item.id)} className="flex items-center gap-1 text-[11px] font-medium text-sky-300 hover:underline">
                        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${openTracks.has(item.id) ? 'rotate-180' : ''}`} aria-hidden="true" />Tracks ({item.parts!.length})
                      </button>
                      {openTracks.has(item.id) && (
                        <ol className="mt-1 max-h-56 space-y-0.5 overflow-y-auto rounded-lg bg-neutral-950/60 p-1.5" aria-label="Album tracks">
                          {item.parts!.map((t, i) => (
                            <li key={t.id}>
                              <button type="button" onClick={() => playTrack(item, i)} title={trackName(t.file)} className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-[11px] text-neutral-200 hover:bg-neutral-800">
                                <span className="w-6 shrink-0 text-right font-mono text-neutral-500">{i + 1}</span><span className="min-w-0 truncate">{trackName(t.file)}</span>
                              </button>
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  )}
                  {item.showLabel && <p className="text-xs text-emerald-300">Show: {item.showLabel}</p>}
                  {item.originalCreator && <p className="text-xs text-neutral-400">Creator: {item.originalCreator}</p>}
                  {item.rightsStatus && <p className="text-[11px] text-amber-200">Rights metadata: {item.rightsStatus}; not a rights determination.</p>}
                  {item.rightsReview === 'PENDING_REVIEW' && <p className="text-[11px] text-amber-200">Rights review pending; withheld from the standard collection.</p>}
                  {item.rightsReview === 'OWNER_APPROVED' && <p className="text-[11px] text-emerald-200">Owner-approved for this collection.</p>}
                  {item.rightsReview === 'ALLOWLIST_PATTERN' && <p className="text-[11px] text-emerald-200">License URL matches the configured allowlist pattern; not legal clearance.</p>}
                  {item.technicalStatus === 'NOT_TESTED' && <p className="text-[11px] text-amber-200">Playability check pending</p>}
                  {item.technicalStatus === 'PROXY_VERIFIED' && <p className="text-[11px] text-amber-200">Bounded Archive range verified; full playback not yet checked.</p>}
                  {item.archiveDetailsUrl && <a href={item.archiveDetailsUrl} target="_blank" rel="noopener noreferrer" className="inline-block text-[11px] text-sky-300 hover:underline">Archive details</a>}
                  {item.sourceFile && <p className="break-all font-mono text-[10px] text-neutral-500" title={item.sourceFile}>Source file: {item.sourceFile}</p>}
                </div>
                <div className="mt-4 pt-3 border-t border-neutral-800 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs text-neutral-500" title={item.durEst ? 'Estimated length' : undefined}><Clock className="h-3.5 w-3.5" aria-hidden="true" />{fmtDur(item.dur, item.durEst) || '—'}{item.availability === 'verified' ? ' · checked' : ''}</span>
                  <button type="button" id={`play-lib-item-${item.id}`} onClick={() => play(item)} className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)]">
                    <Play className="h-3 w-3 fill-current" aria-hidden="true" />{isAudio ? 'Listen' : 'Watch'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : !loading && data ? (
        <div className="rounded-xl border border-neutral-800 bg-neutral-900/30 p-10 text-center space-y-2">
          <FolderArchive className="mx-auto h-8 w-8 text-neutral-600" aria-hidden="true" />
          <h3 className="text-sm font-medium text-neutral-300">{showFavorites ? 'No favorites yet' : 'Nothing matches'}</h3>
          <button type="button" onClick={() => { setCategory(''); setShowId(''); setDecade(null); setQuery(''); setShowFavorites(false); }} className="mt-2 rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-xs text-neutral-200 hover:bg-neutral-700">Clear filters</button>
        </div>
      ) : null}

      {data && data.totalPages > 1 && <div className="flex justify-center"><Pager page={data.page} total={data.totalPages} onPage={setPage} /></div>}
    </div>
  );
}

function AllMyChildrenSeries({
  groupKey, years, query, play,
}: {
  groupKey: string;
  years: Array<{ year: number; count: number }>;
  query: string;
  play: (item: Item) => void;
}) {
  const [year, setYear] = useState<number | null>(null);
  const [episodes, setEpisodes] = useState<SeriesEpisode[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (year === null) { setEpisodes(null); setError(null); return; }
    const controller = new AbortController();
    const params = new URLSearchParams({ year: String(year) });
    if (query) params.set('q', query);
    setLoading(true); setError(null);
    fetch(`/api/library/series/${encodeURIComponent(groupKey)}?${params}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`)))
      .then((result) => { setEpisodes(result.episodes ?? []); setLoading(false); })
      .catch((reason) => {
        if (reason.name !== 'AbortError') { setError(reason?.message ?? 'request failed'); setEpisodes(null); setLoading(false); }
      });
    return () => controller.abort();
  }, [groupKey, year, query, retry]);

  return (
    <div className="mt-3 space-y-3 border-t border-neutral-800 pt-3" data-testid="allmychildren-series-detail">
      <div>
        <p className="mb-2 text-xs font-medium text-neutral-300">Episodes by air-date year</p>
        <div className="flex flex-wrap gap-1.5">
          {years.map((entry) => (
            <button key={entry.year} type="button" aria-pressed={year === entry.year}
              onClick={() => setYear((current) => current === entry.year ? null : entry.year)}
              className={`rounded-lg border px-2.5 py-1.5 text-xs ${year === entry.year ? 'border-emerald-400 bg-emerald-500/15 text-emerald-200' : 'border-neutral-700 bg-neutral-950/60 text-neutral-300 hover:border-neutral-500'}`}>
              {entry.year} <span className="text-neutral-500">({entry.count})</span>
            </button>
          ))}
        </div>
      </div>
      {year !== null && (
        <div data-testid="amc-episode-list" aria-live="polite" className="max-h-[30rem] space-y-2 overflow-y-auto pr-1">
          {loading && <p className="text-xs text-neutral-400">Loading {year} episodes…</p>}
          {error && <div role="alert" className="rounded-lg border border-red-900/60 bg-red-950/30 p-3 text-xs text-red-200">
            Could not load {year} episodes ({error}). <button type="button" onClick={() => setRetry((value) => value + 1)} className="ml-1 underline">Try again</button>
          </div>}
          {!loading && !error && episodes?.length === 0 && <p className="text-xs text-neutral-400">No matching episodes in {year}.</p>}
          {episodes?.map((episode) => {
            const parts = episode.parts ?? [];
            const hasOrderedParts = episode.kindBadge === 'Part' && parts.length > 1;
            const playFirst = () => play({ ...episode, path: parts[0]?.path ?? episode.path });
            return (
              <article key={episode.id} className="rounded-lg border border-neutral-800 bg-neutral-950/60 p-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-neutral-100">{episode.episodeTitle}</div>
                    <div className="mt-0.5 text-[11px] text-neutral-400">
                      {episode.airDate ?? episode.year} · Ep {episode.episodeNumber ?? episode.episode ?? '—'} · {episode.kindBadge ?? 'Episode'}
                    </div>
                    {episode.subtitle && <div className="mt-1 line-clamp-2 text-[11px] text-neutral-500">{episode.subtitle}</div>}
                  </div>
                  <button type="button" onClick={playFirst} aria-label={`${hasOrderedParts ? 'Play all parts in order' : 'Play'}: ${episode.episodeTitle}`}
                    className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)]">
                    <Play className="h-3 w-3 fill-current" aria-hidden="true" />{hasOrderedParts ? 'Play all in order' : 'Play'}
                  </button>
                </div>
                {parts.length > 0 && (parts.length > 1 || episode.kindBadge === 'Part') && (
                  <div className="mt-2 space-y-1 border-t border-neutral-800 pt-2" aria-label="Episode parts">
                    {parts.map((part, index) => {
                      const label = part.part
                        ? `Part ${part.part.number} of ${part.part.total}${part.part.variant ? ` (${part.part.variant.toUpperCase()})` : ''}`
                        : `Part ${index + 1} of ${parts.length}`;
                      return <div key={`${part.identifier}/${part.file}`} className="flex items-center justify-between gap-2 text-[10px] text-neutral-400">
                        <span className="min-w-0 break-all"><strong className="font-medium text-neutral-300">{label}</strong> · {part.file} · {fmtDur(part.durationSeconds, false)}</span>
                        <button type="button" onClick={() => play({ ...episode, path: part.path, title: `${episode.episodeTitle} · ${label}` })}
                          className="shrink-0 rounded border border-neutral-700 px-2 py-1 text-neutral-200 hover:border-[var(--ajn-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)]">
                          Play part
                        </button>
                      </div>;
                    })}
                  </div>
                )}
                {(episode.alternates?.length ?? 0) > 0 && (
                  <details className="mt-2 border-t border-neutral-800 pt-2 text-[10px] text-neutral-400">
                    <summary className="cursor-pointer">Alternate source files ({episode.alternates!.length})</summary>
                    <ul className="mt-1 space-y-1">{episode.alternates!.map((file) => <li key={`${file.identifier}/${file.file}`} className="break-all">{file.file}</li>)}</ul>
                  </details>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Pager({ page, total, onPage }: { page: number; total: number; onPage: (p: number) => void }) {
  return (
    <nav aria-label="Library pages" className="flex shrink-0 items-center gap-2 whitespace-nowrap text-xs text-neutral-400">
      <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page" className="flex h-11 w-11 items-center justify-center rounded border border-neutral-800 disabled:opacity-30 hover:border-neutral-600 md:h-7 md:w-7"><ChevronLeft className="h-3.5 w-3.5" /></button>
      <span>Page {page} of {total}</span>
      <button type="button" disabled={page >= total} onClick={() => onPage(page + 1)} aria-label="Next page" className="flex h-11 w-11 items-center justify-center rounded border border-neutral-800 disabled:opacity-30 hover:border-neutral-600 md:h-7 md:w-7"><ChevronRight className="h-3.5 w-3.5" /></button>
    </nav>
  );
}
