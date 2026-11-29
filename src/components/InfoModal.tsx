// One place for "what state is the app in": network (Offline), News freshness, and the app's JSON manifest.
// Reads the same stores the header status pills use; nothing here is invented. Opened from the info button in the top bar.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Info, X } from 'lucide-react';
import { newsReadyStore } from '../utils/newsReadyStore';
import { describeNewsStatus, describeNetworkStatus } from '../utils/serviceStatus';
import { BUILD_LABEL } from '../buildInfo';

type ManifestState =
  | { phase: 'idle' | 'loading' }
  | { phase: 'ok'; status: number; ms: number; fetchedAt: number; name: string | null; shortName: string | null; version: string | null; display: string | null; startUrl: string | null; keys: number }
  | { phase: 'error'; status: number | null; ms: number; fetchedAt: number; message: string };

const subscribeOnline = (cb: () => void) => { window.addEventListener('online', cb); window.addEventListener('offline', cb); return () => { window.removeEventListener('online', cb); window.removeEventListener('offline', cb); }; };
const getOnline = () => navigator.onLine !== false;
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** Fetches /manifest.json fresh each time the modal opens and reports what really came back. */
function useManifestTelemetry(open: boolean): { state: ManifestState; reload: () => void } {
  const [state, setState] = useState<ManifestState>({ phase: 'idle' });
  const abortRef = useRef<AbortController | null>(null);
  const reload = useCallback(() => {
    abortRef.current?.abort();
    const ac = new AbortController(); abortRef.current = ac;
    setState({ phase: 'loading' });
    const t0 = performance.now();
    fetch('/manifest.json', { cache: 'no-store', signal: ac.signal })
      .then(async (r) => {
        const ms = Math.round(performance.now() - t0);
        if (!r.ok) { setState({ phase: 'error', status: r.status, ms, fetchedAt: Date.now(), message: `HTTP ${r.status}` }); return; }
        const j = (await r.json()) as Record<string, unknown>;
        setState({ phase: 'ok', status: r.status, ms, fetchedAt: Date.now(), name: str(j.name), shortName: str(j.short_name), version: str(j.version), display: str(j.display), startUrl: str(j.start_url), keys: Object.keys(j).length });
      })
      .catch((e: unknown) => { if (ac.signal.aborted) return; setState({ phase: 'error', status: null, ms: Math.round(performance.now() - t0), fetchedAt: Date.now(), message: e instanceof Error ? e.message : 'request failed' }); });
  }, []);
  useEffect(() => { if (open) reload(); return () => abortRef.current?.abort(); }, [open, reload]);
  return { state, reload };
}

const Row = ({ k, v }: { k: string; v: string }) => (<div className="flex justify-between gap-4 py-0.5 text-sm"><dt className="text-neutral-400">{k}</dt><dd className="min-w-0 break-words text-right text-neutral-100">{v}</dd></div>);

export function InfoModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const online = useSyncExternalStore(subscribeOnline, getOnline, () => true);
  const news = useSyncExternalStore(newsReadyStore.subscribe, newsReadyStore.getSnapshot, () => newsReadyStore.getSnapshot());
  const { state: mf, reload } = useManifestTelemetry(open);
  const closeRef = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('keydown', onKey, true); returnTo.current?.focus?.(); };
  }, [open, onClose]);

  if (!open) return null;
  const newsInd = describeNewsStatus(news);
  const netInd = describeNetworkStatus(online);
  const when = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} data-testid="info-modal-backdrop">
      <div role="dialog" aria-modal="true" aria-labelledby="ajn-info-title" data-testid="info-modal"
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-neutral-700 bg-neutral-900 p-5 text-neutral-100 shadow-2xl">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="ajn-info-title" className="flex items-center gap-2 text-lg font-semibold"><Info className="h-5 w-5 text-neutral-400" aria-hidden="true" />App status</h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close app status" className="rounded-lg border border-neutral-700 p-1.5 hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>

        <section aria-labelledby="ajn-info-net" className="border-t border-neutral-800 py-3">
          <h3 id="ajn-info-net" className="mb-1 text-xs font-bold uppercase tracking-wider text-neutral-400">Connection</h3>
          <dl>
            <Row k="Network" v={online ? 'Online' : 'Offline'} />
            {netInd && netInd.detail.map((d, i) => <p key={i} className="text-sm text-neutral-300">{d}</p>)}
          </dl>
        </section>

        <section aria-labelledby="ajn-info-news" className="border-t border-neutral-800 py-3">
          <h3 id="ajn-info-news" className="mb-1 text-xs font-bold uppercase tracking-wider text-neutral-400">News</h3>
          <dl>
            <Row k="Status" v={newsInd.label} />
            <Row k="Server version" v={news.version === null ? 'not seen yet' : String(news.version)} />
            <Row k="Server fetched" v={news.fetchedAt ? new Date(news.fetchedAt).toLocaleString() : 'unknown'} />
            <Row k="Newest aired" v={news.latestAiredAt ? new Date(news.latestAiredAt).toLocaleString() : 'unknown'} />
            <Row k="Stale channels" v={news.staleChannelCount === undefined ? 'unknown' : String(news.staleChannelCount)} />
            <Row k="Last check" v={news.checkedAt ? when(news.checkedAt) : 'not yet'} />
          </dl>
          {newsInd.detail.map((d, i) => <p key={i} className="mt-1 text-sm text-neutral-300">{d}</p>)}
        </section>

        <section aria-labelledby="ajn-info-manifest" className="border-t border-neutral-800 pt-3">
          <div className="mb-1 flex items-center justify-between">
            <h3 id="ajn-info-manifest" className="text-xs font-bold uppercase tracking-wider text-neutral-400">JSON manifest (/manifest.json)</h3>
            <button type="button" onClick={reload} className="rounded-md border border-neutral-700 px-2 py-0.5 text-xs hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">Reload</button>
          </div>
          <dl aria-live="polite">
            <Row k="Build" v={BUILD_LABEL} />
            {(mf.phase === 'idle' || mf.phase === 'loading') && <Row k="Manifest" v="Loading…" />}
            {mf.phase === 'ok' && (<>
              <Row k="Result" v={`HTTP ${mf.status} in ${mf.ms} ms at ${when(mf.fetchedAt)}`} />
              <Row k="Name" v={mf.name ?? mf.shortName ?? 'not set'} />
              <Row k="Version" v={mf.version ?? 'not set in manifest'} />
              <Row k="Display" v={mf.display ?? 'not set'} />
              <Row k="Start URL" v={mf.startUrl ?? 'not set'} />
              <Row k="Fields" v={String(mf.keys)} />
            </>)}
            {mf.phase === 'error' && <Row k="Result" v={`Failed: ${mf.message} (${mf.ms} ms, ${when(mf.fetchedAt)})`} />}
          </dl>
        </section>
      </div>
    </div>
  );
}
