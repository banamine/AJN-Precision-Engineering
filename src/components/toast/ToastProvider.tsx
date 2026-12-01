// Non-blocking notifications: small banners at the top of the page for loading states and errors.
// Nothing here covers the page or traps focus. Errors stay until dismissed (or replaced); info/success fade on their own.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from 'lucide-react';

export type ToastTone = 'info' | 'loading' | 'success' | 'error';
export interface ToastInput {
  /** Same id replaces the toast already showing (so "loading" can turn into "error" without stacking). */
  id: string;
  tone: ToastTone;
  message: string;
  /** Optional one action, e.g. "Try again". */
  action?: { label: string; onClick: () => void };
  /** Milliseconds until it goes away. Default: 6000 for info/success, none for loading/error. 0 = stay. */
  autoDismissMs?: number;
}
interface ToastApi { push: (t: ToastInput) => void; dismiss: (id: string) => void }

const NOOP: ToastApi = { push: () => undefined, dismiss: () => undefined };
const Ctx = createContext<ToastApi>(NOOP);
/** Safe without a provider (tests, demo): calls do nothing. */
export const useToast = (): ToastApi => useContext(Ctx);

const MAX_VISIBLE = 3;
const TONE: Record<ToastTone, { cls: string; Icon: typeof Info }> = {
  info: { cls: 'border-neutral-600/70 bg-neutral-900/95 text-neutral-100', Icon: Info },
  loading: { cls: 'border-sky-600/60 bg-neutral-900/95 text-sky-100', Icon: Loader2 },
  success: { cls: 'border-emerald-600/60 bg-neutral-900/95 text-emerald-100', Icon: CheckCircle2 },
  error: { cls: 'border-red-500/60 bg-red-950/95 text-red-100', Icon: AlertTriangle },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastInput[]>([]);
  const timers = useRef(new Map<string, number>());

  const dismiss = useCallback((id: string) => {
    const t = timers.current.get(id);
    if (t !== undefined) { window.clearTimeout(t); timers.current.delete(id); }
    setToasts((list) => list.filter((x) => x.id !== id));
  }, []);

  const push = useCallback((t: ToastInput) => {
    const old = timers.current.get(t.id);
    if (old !== undefined) { window.clearTimeout(old); timers.current.delete(t.id); }
    setToasts((list) => [...list.filter((x) => x.id !== t.id), t].slice(-MAX_VISIBLE));
    const ms = t.autoDismissMs ?? (t.tone === 'info' || t.tone === 'success' ? 6000 : 0);
    if (ms > 0) timers.current.set(t.id, window.setTimeout(() => dismiss(t.id), ms));
  }, [dismiss]);

  useEffect(() => () => { for (const h of timers.current.values()) window.clearTimeout(h); timers.current.clear(); }, []);
  const api = useMemo<ToastApi>(() => ({ push, dismiss }), [push, dismiss]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <div data-testid="toast-region" className="pointer-events-none fixed inset-x-0 top-20 z-[70] flex flex-col items-center gap-2 px-3">
        {toasts.map((t) => {
          const { cls, Icon } = TONE[t.tone];
          return (
            <div key={t.id} role={t.tone === 'error' ? 'alert' : 'status'} data-testid={`toast-${t.tone}`}
              className={`pointer-events-auto flex w-full max-w-md items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm shadow-lg ${cls}`}>
              <Icon aria-hidden="true" className={`mt-0.5 h-4 w-4 shrink-0 ${t.tone === 'loading' ? 'motion-safe:animate-spin' : ''}`} />
              <span className="min-w-0 flex-1 break-words">{t.message}</span>
              {t.action && <button type="button" onClick={t.action.onClick} className="shrink-0 rounded-md border border-current/40 px-2 py-0.5 text-xs font-semibold hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current">{t.action.label}</button>}
              <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss notification" className="shrink-0 rounded-md p-0.5 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"><X className="h-4 w-4" aria-hidden="true" /></button>
            </div>
          );
        })}
      </div>
    </Ctx.Provider>
  );
}
