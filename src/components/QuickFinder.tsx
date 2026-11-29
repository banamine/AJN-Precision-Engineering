/* Quick Finder (SearchView): one box to find songs, artists/bands, albums, concerts, FM broadcasts, library items, genres and years across the whole
 * library, plus live radio streams (always listed first, straight from the station directory). Autofill while typing; Enter / click plays or jumps.
 * The big manifests load only when the box is first used (the albums manifest alone is ~1.8 MB). Failures are shown, never hidden. */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactElement } from 'react';
import type { PlayProgramCallback } from '../types';
import { registerLiveRadioMeter } from '../utils/mediaRoute';
import { highlightParts } from '../utils/suggest';
import { buildFinderIndex, finderSearch, finderSuggest, KIND_LABEL, type FinderEntry, type FinderKind } from '../utils/quickFinder';

interface Station { id: string; name: string; city?: string; region?: string; country: 'US' | 'CA'; genres: string[]; streamUrl: string; programId: string; corsVerified?: boolean; callSign?: string }
const CHIPS: Array<FinderKind | 'all'> = ['all', 'station', 'song', 'artist', 'album', 'concert', 'broadcast', 'library', 'genre', 'year'];
const DEBOUNCE_MS = 250;

export function QuickFinder({ onPlayProgram }: { onPlayProgram: PlayProgramCallback }): ReactElement {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [kind, setKind] = useState<FinderKind | 'all'>('all');
  const [index, setIndex] = useState<FinderEntry[] | null>(null);
  const [indexError, setIndexError] = useState<string | null>(null);
  const [stations, setStations] = useState<Station[]>([]);
  const [stationError, setStationError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [playing, setPlaying] = useState<string | null>(null);
  const loading = useRef(false);
  const uid = useId();

  const loadIndex = useCallback(() => {
    if (index || loading.current) return; loading.current = true;
    Promise.all([import('../data/onAirSongs.json'), import('../data/musicAlbumsManifest.json'), import('../data/concertPoolsManifest.json'), import('../data/fmBroadcastChannels.json'), import('../data/libraryIndex.json')])
      .then(([s, a, c, f, l]) => setIndex(buildFinderIndex({
        onAirSongs: s.default as never, albums: (a.default as never as { albums: never[] }).albums, concerts: (c.default as never as { pools: never[] }).pools,
        broadcasts: (f.default as never as { broadcasts: never[] }).broadcasts, library: (l.default as never as { items: never[] }).items,
      })))
      .catch((e: unknown) => { loading.current = false; setIndexError(e instanceof Error ? e.message : 'could not load the library lists'); });
  }, [index]);

  useEffect(() => { const t = window.setTimeout(() => setDebounced(query), DEBOUNCE_MS); return () => window.clearTimeout(t); }, [query]);

  // Live radio: asked of the server directory, only when stations are in scope.
  useEffect(() => {
    if (kind !== 'all' && kind !== 'station') { setStations([]); return; }
    if (debounced.trim().length < 2 && kind !== 'station') { setStations([]); return; }
    const ctl = new AbortController(); setStationError(null);
    const params = new URLSearchParams({ page: '1', pageSize: kind === 'station' ? '24' : '6' }); if (debounced.trim()) params.set('q', debounced.trim());
    fetch(`/api/live-radio/stations?${params}`, { signal: ctl.signal })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() as Promise<{ items: Station[] }>; })
      .then((j) => setStations(j.items ?? []))
      .catch((e: unknown) => { if (!ctl.signal.aborted) { setStations([]); setStationError(`Live radio list unavailable: ${e instanceof Error ? e.message : 'request failed'}`); } });
    return () => ctl.abort();
  }, [debounced, kind]);

  const results = useMemo(() => (index && debounced.trim() ? finderSearch(index, debounced, kind === 'station' ? 'all' : kind, 40).filter(() => kind !== 'station') : []), [index, debounced, kind]);
  const suggestions = useMemo(() => (index && open ? finderSuggest(index, query, 8) : []), [index, query, open]);

  const playStation = (s: Station): void => {
    const where = [s.city, s.region].filter(Boolean).join(', ');
    if (s.corsVerified) registerLiveRadioMeter(s.id);
    setPlaying(s.id); onPlayProgram(s.streamUrl, s.name, where || (s.country === 'CA' ? 'Canada' : 'United States'), 'audio', s.id, 'audio-podcasts', s.programId);
  };
  const choose = (e: FinderEntry): void => {
    if (e.jump) { setQuery(e.jump); setDebounced(e.jump); setKind(e.kind === 'artist' ? 'song' : 'all'); return; }
    if (!e.play) return; setPlaying(e.id);
    onPlayProgram(e.play.src, e.play.title, e.play.subtitle, e.play.mediaType, e.play.channelId, e.play.guideId, e.play.programId);
  };
  const rows: Array<{ key: string; node: ReactElement }> = [];
  for (const s of stations) rows.push({ key: `st:${s.id}`, node: (
    <button type="button" data-testid="finder-station" onClick={() => playStation(s)} className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400">
      <span className="rounded bg-red-600 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-white">Live</span>
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-neutral-100">{s.name}</span>
        <span className="block truncate text-xs text-neutral-400">{[s.callSign, s.city, s.region, s.genres?.[0]].filter(Boolean).join(' · ')}</span></span>
      <span className="text-xs text-amber-300">{playing === s.id ? 'Tuned' : 'Tune in'}</span></button>) });
  for (const e of results) rows.push({ key: e.id, node: (
    <button type="button" data-testid="finder-result" data-kind={e.kind} onClick={() => choose(e)} className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">
      <span className="w-20 shrink-0 text-[10px] font-bold uppercase tracking-wider text-sky-300">{KIND_LABEL[e.kind]}</span>
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-neutral-100">{highlightParts(e.title, debounced).map((p, i) => (p.match ? <mark key={i} className="bg-amber-400/30 text-amber-100">{p.text}</mark> : <span key={i}>{p.text}</span>))}</span>
        <span className="block truncate text-xs text-neutral-400">{e.sub}</span></span>
      <span className="text-xs text-neutral-400">{e.jump ? 'Show' : playing === e.id ? 'Playing' : 'Play'}</span></button>) });

  return (
    <section aria-label="Quick Finder" data-testid="quick-finder" className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-4 backdrop-blur space-y-3">
      <div className="relative">
        <input type="text" role="combobox" aria-expanded={open && suggestions.length > 0} aria-controls={`${uid}-list`} aria-autocomplete="list" autoComplete="off" data-testid="finder-input"
          aria-activedescendant={open && active >= 0 ? `${uid}-opt-${active}` : undefined} value={query} placeholder="Find songs, artists, bands, radio stations, concerts, albums, years, genres…"
          onFocus={() => { loadIndex(); setOpen(true); }} onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          onChange={(e) => { setQuery(e.target.value); setActive(-1); setOpen(true); loadIndex(); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, suggestions.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, -1)); }
            else if (e.key === 'Enter') { if (active >= 0 && suggestions[active]) { setQuery(suggestions[active]); setDebounced(suggestions[active]); } else setDebounced(query); setOpen(false); }
            else if (e.key === 'Escape') setOpen(false);
          }}
          className="w-full rounded-xl border border-neutral-700 bg-neutral-950 px-4 py-2.5 text-sm text-neutral-100 placeholder-neutral-500 focus:border-sky-500/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400" />
        {open && suggestions.length > 0 && (
          <ul id={`${uid}-list`} role="listbox" className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-neutral-700 bg-neutral-900 shadow-xl">
            {suggestions.map((s, i) => (
              <li key={s} id={`${uid}-opt-${i}`} role="option" aria-selected={i === active}>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { setQuery(s); setDebounced(s); setOpen(false); }}
                  className={`block min-h-11 w-full px-3 text-left text-sm ${i === active ? 'bg-neutral-800 text-white' : 'text-neutral-200 hover:bg-neutral-800'}`}>
                  {highlightParts(s, query).map((p, j) => (p.match ? <b key={j} className="text-amber-300">{p.text}</b> : <span key={j}>{p.text}</span>))}</button></li>))}
          </ul>)}
      </div>
      <div role="group" aria-label="Filter by type" className="flex flex-wrap gap-1.5">
        {CHIPS.map((c) => (
          <button key={c} type="button" aria-pressed={kind === c} data-testid={`finder-chip-${c}`} onClick={() => setKind(c)}
            className={`min-h-9 rounded-full border px-3 text-[11px] font-bold uppercase tracking-wider ${kind === c ? 'border-amber-400 bg-amber-400/15 text-amber-200' : 'border-neutral-700 text-neutral-300 hover:bg-neutral-800'}`}>{c === 'all' ? 'Everything' : KIND_LABEL[c as FinderKind]}</button>))}
      </div>
      {indexError && <p role="alert" className="text-xs text-red-300">{indexError}</p>}
      {stationError && <p role="status" className="text-xs text-amber-300">{stationError}</p>}
      {!index && !indexError && (query || kind !== 'all') && <p className="text-xs text-neutral-400">Loading the library lists…</p>}
      {rows.length > 0
        ? <ul data-testid="finder-results" className="max-h-[22rem] space-y-0.5 overflow-y-auto">{rows.map((r) => <li key={r.key}>{r.node}</li>)}</ul>
        : debounced.trim() && index && !stationError ? <p className="text-xs text-neutral-400">Nothing found for “{debounced}”. Try fewer words, or another type.</p> : null}
    </section>
  );
}
