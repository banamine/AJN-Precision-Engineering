import { useEffect, useState, type ReactElement } from 'react';
import { episodeDateLabel, type Chapter } from '../utils/episodeInfo';
import { fmtMS } from '../utils/podcastAdSkip';
import { initialsOf } from '../utils/podcastArt';

export interface EpisodeInfoData { publishedAt: number; title: string; show: string; imageUrl: string | null; notes: string; chapters: Chapter[]; partial?: boolean }
export type EpisodeInfoState = { kind: 'off' } | { kind: 'loading' } | { kind: 'none' } | { kind: 'error' } | { kind: 'ok'; data: EpisodeInfoData };

/** Loads the playing episode's date, notes and chapters on demand (they are not part of the guide). */
export function useEpisodeInfo(url: string | null): { state: EpisodeInfoState; retry: () => void } {
  const [state, setState] = useState<EpisodeInfoState>({ kind: 'off' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!url) { setState({ kind: 'off' }); return; }
    const ctl = new AbortController();
    setState({ kind: 'loading' });
    (async () => {
      try {
        const r = await fetch(`/api/podcast/episode-info?url=${encodeURIComponent(url)}`, { signal: ctl.signal });
        if (r.status === 404) { setState({ kind: 'none' }); return; }
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data = await r.json() as EpisodeInfoData;
        if (!Array.isArray(data.chapters) || typeof data.notes !== 'string') throw new Error('bad answer');
        setState({ kind: 'ok', data });
      } catch { if (!ctl.signal.aborted) setState({ kind: 'error' }); }
    })();
    return () => ctl.abort();
  }, [url, attempt]);
  return { state, retry: () => setAttempt((n) => n + 1) };
}

export function EpisodeNotes({ state, retry, artUrl }: { state: EpisodeInfoState; retry: () => void; artUrl?: string | null }): ReactElement {
  const [bad, setBad] = useState(false);
  const data = state.kind === 'ok' ? state.data : null;
  const art = data?.imageUrl || artUrl || null;
  useEffect(() => { setBad(false); }, [art]);
  if (state.kind === 'loading') return <p className="text-xs text-neutral-400">Loading episode details…</p>;
  if (state.kind === 'error') return <p className="text-xs text-amber-200">Episode details did not load. <button type="button" onClick={retry} className="font-bold underline">Try again</button></p>;
  if (!data) return <p className="text-xs text-neutral-400">The feed has no details for this episode.</p>;
  return (
    <div data-testid="episode-notes">
      <div className="flex items-start gap-2.5">
        <span aria-hidden="true" className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/10 text-lg font-black text-neutral-200">
          {art && !bad ? <img src={art} alt="" referrerPolicy="no-referrer" onError={() => setBad(true)} className="h-full w-full object-cover" data-testid="episode-art" /> : initialsOf(data.show)}
        </span>
        <div className="min-w-0">
          <p data-testid="episode-date" className="text-sm font-extrabold leading-tight text-[#f3c15a]">{episodeDateLabel(data.publishedAt)}</p>
          <p className="mt-1 line-clamp-3 text-xs font-semibold leading-snug text-white">{data.title}</p>
        </div>
      </div>
      {data.notes
        ? <p data-testid="episode-notes-text" className="mt-2 whitespace-pre-line break-words text-xs leading-relaxed text-neutral-200">{data.notes}</p>
        : <p className="mt-2 text-xs text-neutral-400">The feed has no show notes for this episode.</p>}
      {data.partial && <p className="mt-2 text-[11px] text-neutral-500">Short copy: the live feed has not been read yet.</p>}
    </div>
  );
}

export function EpisodeChapters({ chapters, getMedia }: { chapters: Chapter[]; getMedia: () => HTMLMediaElement | null }): ReactElement {
  const [at, setAt] = useState(0);
  useEffect(() => {
    const tick = () => setAt(getMedia()?.currentTime ?? 0);
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [getMedia]);
  let current = -1;
  chapters.forEach((c, i) => { if (c.start <= at + 0.5) current = i; });
  const jump = (s: number) => { const m = getMedia(); if (m) { m.currentTime = s; setAt(s); } };
  return (
    <div data-testid="episode-chapters">
      <ol className="flex flex-col gap-0.5">
        {chapters.map((c, i) => (
          <li key={c.start}>
            <button type="button" onClick={() => jump(c.start)} aria-current={i === current ? 'true' : undefined}
              className={`flex w-full gap-2 rounded-md px-1.5 py-1.5 text-left text-xs leading-snug focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${i === current ? 'bg-[#E06D3B]/25 font-bold text-white' : 'text-neutral-200 hover:bg-white/10'}`}>
              <span className="w-12 shrink-0 tabular-nums text-[#f3c15a]">{fmtMS(c.start)}</span><span className="min-w-0 break-words">{c.title}</span>
            </button>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-[11px] text-neutral-500">Times come from the show. Inserted ads can shift them.</p>
    </div>
  );
}
