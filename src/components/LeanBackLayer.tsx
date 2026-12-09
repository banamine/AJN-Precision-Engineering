// Lean-back mode (Dusk skin, user toggle in Appearance; never auto-guessed): D-pad spatial focus and Back/Home keys.
// Shared remote actions live here (moveFocus, goBackStep, runStep); the on-screen remote itself is src/components/FloatingRemote.tsx.
import { stepGain } from '../utils/volumeScale';
import { useEffect } from 'react';
import { backPlan, onPlayerPage, pickNext, type Dir, type RemoteStep } from '../leanback/leanNav';

const FOCUSABLE = 'button, a[href], [role="tab"], [role="button"], select, input:not([type="hidden"]), textarea, [tabindex]:not([tabindex="-1"])';
const calm = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const DIR_OF: Record<string, Dir> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

export function isTyping(t: HTMLElement | null): boolean {
  if (!t) return false;
  if (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
  return t.tagName === 'INPUT' && !['button', 'checkbox', 'radio', 'submit', 'range'].includes((t as HTMLInputElement).type);
}
export function visible(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled || el.closest('[aria-hidden="true"], [inert]')) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
}
function focusables(): HTMLElement[] {
  const remote = document.querySelector<HTMLElement>('[data-ajn-remote]');
  const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
  const scope: ParentNode = dialog ?? document.querySelector('.ajn-platform-shell') ?? document;
  return Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => visible(el) && (!remote || !el.closest('[data-ajn-remote]')));
}
function focusEl(el: HTMLElement) {
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: calm() ? 'auto' : 'smooth' });
}
export const playingMedia = (): HTMLMediaElement | null => {
  const all = Array.from(document.querySelectorAll<HTMLMediaElement>('video, audio'));
  return all.find((m) => !m.paused) ?? all.find((m) => !!m.currentSrc) ?? null;
};

const GUIDE_START = '[data-on-air="true"], .mg-cell.is-now, [role="gridcell"], [data-epg-block]';
const markNav = () => document.documentElement.setAttribute('data-ajn-remote-nav', '1');
const scrollParent = (el: HTMLElement | null): HTMLElement | null => {
  for (let n = el?.parentElement ?? null; n; n = n.parentElement) {
    const o = getComputedStyle(n).overflowY;
    if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight + 4) return n;
  }
  return null;
};

export function moveFocus(dir: Dir): void {
  markNav();
  const list = focusables();
  if (!list.length) return;
  const active = document.activeElement as HTMLElement | null;
  if (!active || active === document.body || !list.includes(active)) {
    const start = list.find((el) => el.matches(GUIDE_START)) ?? list[0]; // on a guide, begin on what is on air now
    focusEl(start); return;
  }
  const box = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
  // Live TV Guide: stay inside the grid (programs <-> programs, channels <-> channels), never jump to the toolbar
  let cands = list;
  if (active.matches('[data-epg-block]')) cands = list.filter((el) => el.matches('[data-epg-block]') || (dir === 'left' && !!el.closest('[data-epg-channel-row]')));
  else if (active.closest('[data-epg-channel-row]')) cands = list.filter((el) => !!el.closest('[data-epg-channel-row]') || (dir === 'right' && el.matches('[data-epg-block]')));
  const id = pickNext(box(active), cands.map((el, i) => ({ id: i, box: box(el) })), dir);
  if (id !== null) { focusEl(cands[id]); return; }
  if (dir === 'up' || dir === 'down') { // nothing rendered that way (virtual lists): scroll a little, then try once more
    const sp = scrollParent(active);
    if (!sp) return;
    sp.scrollBy({ top: (dir === 'down' ? 1 : -1) * Math.max(120, sp.clientHeight * 0.5), behavior: 'auto' });
    window.setTimeout(() => {
      const again = focusables(); const cur = document.activeElement as HTMLElement | null;
      if (!cur || !again.includes(cur)) return;
      const b = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
      const nid = pickNext(b(cur), again.map((el, i) => ({ id: i, box: b(el) })), dir);
      if (nid !== null) focusEl(again[nid]);
    }, 160);
  }
}

/** A real-remote arrow press: send the SAME key the keyboard sends to the focused item (guide grids handle their own arrows);
 *  when nothing handles it, move focus spatially. */
export function dpad(dir: Dir): void {
  markNav();
  const a = document.activeElement as HTMLElement | null;
  const key = dir === 'up' ? 'ArrowUp' : dir === 'down' ? 'ArrowDown' : dir === 'left' ? 'ArrowLeft' : 'ArrowRight';
  if (a && a !== document.body && a.closest('[role="gridcell"], [role="grid"], [data-epg-block], [data-epg-channel-row]')) {
    const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    a.dispatchEvent(ev);
    if (ev.defaultPrevented) return;
  }
  moveFocus(dir);
}

/** OK / Select: the focused item gets Enter; if nothing handled it, it is clicked. */
export function activate(): string | null {
  const a = document.activeElement as HTMLElement | null;
  if (!a || a === document.body) return 'Nothing is selected: press an arrow first';
  if (a.closest('[data-ajn-remote]')) return 'Nothing is selected: press an arrow first';
  const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  a.dispatchEvent(ev);
  if (!ev.defaultPrevented) a.click();
  return null;
}

export function goBackStep(): string {
  const dialogOpen = !!document.querySelector('[role="dialog"][aria-modal="true"], [role="menu"]');
  const drawer = document.querySelector<HTMLElement>('main [aria-expanded="true"][aria-controls], main li button[aria-expanded="true"]');
  const step = backPlan({ dialogOpen, openDrawer: !!drawer, hash: window.location.hash });
  if (step === 'escape') (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  else if (step === 'close-drawer') drawer?.click();
  else if (step === 'home') window.location.hash = '';
  return step === 'none' ? 'Already on Home' : 'Back';
}

/** Runs one remote plan step. Returns a short truthful note when nothing could be done, otherwise null. */
export function runStep(step: RemoteStep): string | null {
  switch (step.kind) {
    case 'focus': dpad(step.dir); return null;
    case 'key': window.dispatchEvent(new KeyboardEvent('keydown', { key: step.key, bubbles: true, cancelable: true })); return null;
    case 'click-focused': return activate();
    case 'back': return goBackStep() === 'Back' ? null : 'Already on Home';
    case 'hash': window.location.hash = step.value; return null;
    case 'channel': {
      const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-epg-channel-row], .mg-row[role="row"]')).filter(visible);
      if (!rows.length) return 'No channels on screen';
      markNav();
      const cur = rows.findIndex((r) => r.contains(document.activeElement));
      const idx = (cur < 0 ? (step.dir === 1 ? -1 : rows.length) : cur) + step.dir;
      if (idx >= rows.length || idx < 0) { // edge of the rendered rows: scroll, then step once more
        const sp = scrollParent(rows[Math.min(rows.length - 1, Math.max(0, cur))]);
        if (sp) { sp.scrollBy({ top: step.dir * Math.max(120, sp.clientHeight * 0.5), behavior: 'auto' }); window.setTimeout(() => { runStep(step); }, 160); return null; }
        return step.dir === 1 ? 'Last channel' : 'First channel';
      }
      const next = rows[idx];
      const target = next.querySelector<HTMLElement>('[data-on-air="true"], .mg-cell.is-now') ?? next.querySelector<HTMLElement>('[data-epg-block], .mg-cell') ?? next.querySelector<HTMLElement>('button');
      if (target) focusEl(target);
      return null;
    }
    case 'info': {
      const b = Array.from(document.querySelectorAll<HTMLElement>('button[aria-label*="info" i], [data-testid*="info" i]')).find(visible);
      if (!b) return 'No info on this screen';
      b.click(); return null;
    }
    case 'media': {
      const m = playingMedia();
      if (!m) return document.querySelector('[data-testid="walls-page"]') ? 'This wall plays through YouTube; use its own volume' : 'Nothing is playing';
      if (step.op === 'toggle') { if (m.paused) void m.play().catch(() => undefined); else m.pause(); }
      else if (step.op === 'mute') m.muted = !m.muted;
      else m.volume = stepGain(m.volume, step.op === 'vol+' ? 1 : -1);
      return null;
    }
    case 'none': return step.reason;
  }
}

/** Lean-back keys (D-pad focus, Home, Backspace). The on-screen remote now lives in FloatingRemote and is mounted on every page. */
export function LeanBackLayer() {
  useEffect(() => {
    const first = focusables()[0];
    if (first && (!document.activeElement || document.activeElement === document.body)) focusEl(first); // a focus ring is always present
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (isTyping(t)) return;
      if (e.key === 'Home') { e.preventDefault(); window.location.hash = ''; return; }
      if (e.key === 'Backspace') { e.preventDefault(); goBackStep(); return; }
      const dir = DIR_OF[e.key];
      if (!dir || e.defaultPrevented || e.shiftKey) return;
      if (t?.closest('[data-ajn-remote]')) return; // the remote handles its own arrows
      if (onPlayerPage(window.location.hash)) return; // the player owns arrows on its page
      if (t?.tagName === 'INPUT' && (t as HTMLInputElement).type === 'range' && (dir === 'left' || dir === 'right')) return;
      e.preventDefault(); moveFocus(dir);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return null;
}
