// Mini guide for the Discover page: a compact "on now / next" list that fills the space under Live Now.
// Expand opens the Main Guide View; Close folds it to a one-line bar (remembered in this browser).
// Same data and same tuning rules as the Main Guide View (loadSchedule -> buildRows -> tuneIn); nothing is invented:
// a channel with no schedule shows no times.
import { ChannelIcon } from './ChannelIcon';
import { WallsStrip } from './WallsStrip';
import { useEffect, useMemo, useState } from 'react';
import { Tv, Maximize2, ChevronDown, ChevronUp, Search } from 'lucide-react';
import type { Destination, NowPlayingMedia, PlayProgramCallback, ScheduleChannel } from '../types';
import { favId, readFavs, toggleFav } from './prefs';
import { loadSchedule } from '../guide/loadSchedule';
import { mediaTypeFor, programPath, tuneIn } from '../guide/liveTune';
import { localHours } from '../guide/groupProgramsForGrid';
import { bufferGaugeMetadata } from '../utils/bufferGauge';
import { buildRows, cellAt, formatClock, formatRemaining, nowMinutes, progressPct, searchRows, type Cell, type GuideRowModel } from './model';

type TabId = 'live-tv' | 'cable-tv' | 'classic-tv';
const TABS: { id: TabId; label: string }[] = [{ id: 'live-tv', label: 'Live' }, { id: 'cable-tv', label: 'Cable' }, { id: 'classic-tv', label: 'Classic' }];
const SHORTCUTS: { dest: Destination; label: string }[] = [
  { dest: 'shows', label: 'Shows' }, { dest: 'radio', label: 'Listen' }, { dest: 'library', label: 'Vault' },
  { dest: 'on-air', label: 'On Air' }, { dest: 'classic-tv', label: 'Classic TV' }, { dest: 'news', label: 'News' },
];
const FOLD_KEY = 'ajn.home.miniGuide.v1';
const MAX_ROWS = 40;

type Load = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; channels: ScheduleChannel[] };

function readFolded(): boolean { try { return localStorage.getItem(FOLD_KEY) === 'closed'; } catch { return false; } }
function writeFolded(v: boolean): void { try { localStorage.setItem(FOLD_KEY, v ? 'closed' : 'open'); } catch { /* lasts this visit */ } }

export default function MiniGuide({ onNavigate, onPlayProgram, nowPlaying = null }: { onNavigate: (d: Destination) => void; onPlayProgram: PlayProgramCallback; nowPlaying?: NowPlayingMedia | null }) {
  const [favs, setFavs] = useState<string[]>(() => readFavs());
  const [folded, setFolded] = useState(readFolded);
  const [tab, setTab] = useState<TabId>('cable-tv');
  const [loads, setLoads] = useState<Partial<Record<TabId, Load>>>({});
  const [query, setQuery] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => { if (folded) return; const id = window.setInterval(() => setNowMs(Date.now()), 30_000); return () => window.clearInterval(id); }, [folded]);
  const load = (id: TabId) => {
    setLoads((m) => ({ ...m, [id]: { status: 'loading' } }));
    loadSchedule(id)
      .then((channels) => setLoads((m) => ({ ...m, [id]: { status: 'ready', channels } })))
      .catch((e: unknown) => setLoads((m) => ({ ...m, [id]: { status: 'error', message: e instanceof Error ? e.message : String(e) } })));
  };
  useEffect(() => { if (!folded && !loads[tab]) load(tab); }, [folded, tab, loads]); // eslint-disable-line react-hooks/exhaustive-deps

  const state = loads[tab];
  const nowMin = nowMinutes(nowMs);
  const nowHour = nowMin / 60;
  const allRows = useMemo(() => (state?.status === 'ready' ? buildRows(tab, state.channels, nowMs) : []), [state, tab, nowMs]);
  const rows = useMemo(() => {
    const found = searchRows(allRows, query);
    const isFav = (r: GuideRowModel) => favs.includes(favId(tab, r.channel.id));
    return [...found.filter(isFav), ...found.filter((r) => !isFav(r))]; // favorites first
  }, [allRows, query, favs, tab]);

  const toggle = (v: boolean) => { setFolded(v); writeFolded(v); };

  const tune = (row: GuideRowModel, at?: Cell | null, fromStart = false) => {
    const cell = at === undefined ? cellAt(row, nowMin) : at;
    const program = cell?.program ?? row.channel.programs[0];
    const basePath = program ? programPath(program) : '';
    if (!program || !basePath) return;
    const { sHour, eHour } = localHours(program, nowMs);
    const onAirNow = Boolean(cell) && cell!.startMin <= nowMin && cell!.endMin > nowMin;
    const t = onAirNow && !fromStart ? tuneIn(program, sHour, eHour, nowHour, nowMs) : { path: basePath, startAtSeconds: undefined };
    const meta = program.metadata as Record<string, unknown> | undefined;
    onPlayProgram(
      t.path, program.title, row.channel.name, mediaTypeFor(program, row.channel, program.guideId || tab), row.channel.id, program.guideId, program.id,
      program.sourceId ?? (meta?.sourceId as string | undefined), program.assetId ?? (meta?.assetId as string | undefined), t.startAtSeconds, bufferGaugeMetadata(program.metadata),
    );
  };

  const shell = 'rounded-2xl border border-[#3a3f55] bg-[#141827] text-[#f4f5f8] shadow-xl';
  const chip = 'inline-flex min-h-[32px] items-center rounded-full border border-[#3a3f55] bg-[#1b2136] px-3 text-xs font-semibold text-[#f4f5f8] hover:border-[#f3c15a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#f3c15a]';

  if (folded) {
    return (
      <section aria-label="Mini guide (closed)" data-testid="mini-guide" data-state="closed" className={`${shell} flex items-center justify-between gap-2 px-3 py-2`}>
        <span className="flex items-center gap-2 text-sm font-semibold"><Tv className="h-4 w-4 text-[#f3c15a]" aria-hidden="true" />Guide</span>
        <button type="button" className={chip} onClick={() => toggle(false)} aria-expanded="false">Show guide <ChevronDown className="ml-1 h-3.5 w-3.5" aria-hidden="true" /></button>
      </section>
    );
  }

  return (
    <section aria-label="Mini guide" data-testid="mini-guide" data-state="open" className={`${shell} min-w-0 overflow-hidden`}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#3a3f55] px-3 py-2">
        <h2 className="flex items-center gap-2 text-base font-semibold" style={{ fontFamily: 'Newsreader, Georgia, serif' }}><Tv className="h-4 w-4 text-[#f3c15a]" aria-hidden="true" />On now</h2>
        <div className="flex items-center gap-1.5">
          <button type="button" className={`${chip} border-[#f3c15a] text-[#f3c15a]`} onClick={() => onNavigate('main-guide')} title="Open the full Main Guide View"><Maximize2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Expand</button>
          <button type="button" className={chip} onClick={() => toggle(true)} aria-label="Close the mini guide" title="Close"><ChevronUp className="h-3.5 w-3.5" aria-hidden="true" /></button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2" role="tablist" aria-label="Guides">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => { setTab(t.id); setQuery(''); }}
            className={`${chip} ${tab === t.id ? 'border-[#f3c15a] bg-[#f3c15a] text-[#12141e]' : ''}`}>{t.label}</button>
        ))}
        <label className="ml-auto flex min-w-0 flex-1 items-center gap-1.5 rounded-full border border-[#3a3f55] bg-[#0b0e18] px-2.5 text-xs sm:max-w-[9rem]">
          <Search className="h-3.5 w-3.5 shrink-0 text-[#b4bcd0]" aria-hidden="true" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find channel" aria-label="Find a channel in the mini guide" className="min-h-[30px] w-full min-w-0 bg-transparent text-xs text-[#f4f5f8] outline-none placeholder:text-[#b4bcd0]" />
        </label>
      </div>

      <div className="mt-2 max-h-[17.5rem] overflow-y-auto px-2 pb-2" data-testid="mini-guide-list">
        {(!state || state.status === 'loading') && <p role="status" className="px-2 py-4 text-xs text-[#b4bcd0]">Loading guide…</p>}
        {state?.status === 'error' && (
          <div role="alert" className="px-2 py-3 text-xs text-[#ea6079]">This guide did not load: {state.message}
            <button type="button" className={`${chip} ml-2`} onClick={() => load(tab)}>Try again</button></div>
        )}
        {state?.status === 'ready' && rows.length === 0 && <p className="px-2 py-4 text-xs text-[#b4bcd0]">{query ? 'No channel matches.' : 'No channels in this guide.'}</p>}
        {state?.status === 'ready' && rows.slice(0, MAX_ROWS).map((row) => {
          const cell = cellAt(row, nowMin);
          const next = cell ? row.cells.find((c) => c.startMin >= cell.endMin) : undefined;
          const live = row.kind === 'LIVE';
          const playing = Boolean(nowPlaying?.channelId) && nowPlaying?.channelId === row.channel.id;
          const fav = favs.includes(favId(tab, row.channel.id));
          return (
            <div key={row.key} className="relative mb-1" data-playing={playing ? 'true' : undefined}>
              <button type="button" onClick={() => tune(row)} aria-label={`Play ${row.parsed.clean}${cell ? `: ${cell.title}` : ''}`}
                className={`flex w-full min-w-0 items-center gap-2.5 rounded-xl border px-2 py-1.5 ${playing && next && !live ? 'pr-[4.5rem]' : 'pr-10'} text-left hover:border-[#f3c15a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#f3c15a] ${playing ? 'border-[#f3c15a] bg-[#212842]' : 'border-transparent bg-[#1b2136]'}`}>
                <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#0b0e18] text-[11px] font-bold text-[#f3c15a]">
                  <ChannelIcon channel={row.channel} initials={row.parsed.initials} className="h-full w-full object-contain" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-bold">{row.parsed.clean}</span>
                    {playing && <span className="shrink-0 rounded bg-[#f3c15a] px-1 text-[9px] font-black uppercase text-[#12141e]">Playing</span>}
                    {live && <span className="shrink-0 rounded bg-[#ea6079] px-1 text-[9px] font-black uppercase text-[#12141e]">Live</span>}
                    {row.kind === 'AJN LOOP' && <span className="shrink-0 rounded border border-[#f3c15a]/60 px-1 text-[9px] font-bold uppercase text-[#f3c15a]" title="AJN replay schedule, not the original air time">AJN</span>}
                  </span>
                  <span className="block truncate text-[11px] text-[#d6dbe8]">{cell ? cell.title : (live ? (row.channel.programs[0]?.title ?? 'Live feed') : 'Nothing scheduled right now')}</span>
                  {cell && !live && (
                    <span className="mt-0.5 flex items-center gap-1.5">
                      <span className="h-1 flex-1 overflow-hidden rounded bg-[#2a3047]"><span className="block h-full bg-[#f3c15a]" style={{ width: `${progressPct(cell, nowMin)}%` }} /></span>
                      <span className="shrink-0 text-[10px] text-[#b4bcd0]">{formatRemaining(cell.endMin, nowMin)}</span>
                    </span>
                  )}
                  {next && !live && <span className="block truncate text-[10px] text-[#b4bcd0]">Next {formatClock(next.startMin)} · {next.title}</span>}
                </span>
              </button>
              <button type="button" aria-pressed={fav} aria-label={fav ? `Remove ${row.parsed.clean} from favorites` : `Add ${row.parsed.clean} to favorites`} title={fav ? 'Favorite. Click to remove' : 'Add to favorites'}
                onClick={() => setFavs(toggleFav(favId(tab, row.channel.id)))}
                className={`absolute right-1 top-1 h-8 w-8 rounded-lg text-base leading-none hover:bg-[#212842] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#f3c15a] ${fav ? 'text-[#f3c15a]' : 'text-[#b4bcd0]'}`}>{fav ? '★' : '☆'}</button>
              {playing && next && !live && (
                <button type="button" onClick={() => tune(row, next, true)} aria-label={`Play next: ${next.title}`}
                  className="absolute bottom-1.5 right-1 rounded-full border border-[#f3c15a] bg-[#141827] px-2 py-0.5 text-[10px] font-bold text-[#f3c15a] hover:bg-[#f3c15a] hover:text-[#12141e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#f3c15a]">Next ⏭</button>
              )}
            </div>
          );
        })}
        {state?.status === 'ready' && rows.length > MAX_ROWS && (
          <button type="button" className={`${chip} mx-1 mt-1`} onClick={() => onNavigate('main-guide')}>{rows.length - MAX_ROWS} more in the full guide</button>
        )}
      </div>

      <WallsStrip onNavigate={onNavigate} className="mx-2 mb-1 !rounded-lg" />
      <nav aria-label="Quick menu" className="flex flex-wrap gap-1.5 border-t border-[#3a3f55] px-3 py-2">
        {SHORTCUTS.map((s) => <button key={s.dest} type="button" className={chip} onClick={() => onNavigate(s.dest)}>{s.label}</button>)}
      </nav>
    </section>
  );
}
