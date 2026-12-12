// Configurable floating TV remote. The layout is data (src/remote/layout.ts); what a button does lives in src/remote/actions.ts.
// Truthful by design: lit rockers and the Now Playing strip are read from the screen; a button with nothing to act on says so.
// R shows/minimises it, E edits it, drag the header (or Alt+Arrows) to move it, Esc closes a menu then minimises, X hides it until R.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPE, type ReactElement } from 'react';
import { isTyping } from './LeanBackLayer';
import { ICONS, KIND_MARKS } from '../remote/icons';
import RemoteEditor from '../remote/RemoteEditor';
import { runAction, readLit, readOnAir, trackPages, expandOrMini, wallOfHash, type Lit, type OnAir, type Result } from '../remote/actions';
import {
  MAX_BUTTONS, MAX_COLS, MAX_ROWS, SYSTEM_TARGETS, cloneLayout, defaultLayout, defaultTarget, describe, findFirstFreeCell, fitsInGrid, kindShort, resolveCollisions, validateLayout,
  type ActionKind, type RemoteBtn, type SysTarget,
} from '../remote/layout';
import './floatingRemote.css';

type Mode = 'min' | 'open' | 'off';
interface Item { label: string; run: () => void }
interface Pos { x: number; y: number }
const POS_KEY = 'ajn.remote.pos.v1';
const LAYOUT_KEY = 'ajn.remote.layout.v1';

/** every system control must exist (it may be hidden); a layout without one is refused */
const systemProblem = (l: readonly RemoteBtn[]): string | null => {
  for (const t of SYSTEM_TARGETS) if (!l.some((b) => b.action === 'system' && b.target === t)) return `The layout has no "${t}" control.`;
  return null;
};
const checkLayout = (a: unknown): string | null => validateLayout(a) ?? systemProblem(a as RemoteBtn[]);
function loadLayout(): RemoteBtn[] {
  try { const raw = localStorage.getItem(LAYOUT_KEY); if (raw) { const v = JSON.parse(raw) as unknown; if (!checkLayout(v)) return v as RemoteBtn[]; } } catch { /* unreadable: use the default */ }
  return defaultLayout();
}
const saveLayout = (l: RemoteBtn[]) => { try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(l)); } catch { /* storage blocked */ } };

const KEYS_HELP: Array<[string, string]> = [
  ['R', 'Show or minimise the remote'], ['E', 'Edit the layout'], ['F', 'Expand to the full Player, or back to mini'], ['Drag the header', 'Move it anywhere'], ['Alt + Arrows', 'Nudge it (Shift for bigger steps)'],
  ['Enter or Space', 'Press the focused button'], ['Button shortcuts', 'The small letter on a key (P / O / S, 1 to 7 ...)'], ['Esc', 'Close a menu or panel, then minimise'],
  ['Edit: Alt + Arrows', 'Move the chosen button (Shift + Alt resizes)'], ['Right-click', 'Open the actions menu'],
];
const SYS_PRESS: Record<string, string> = { up: 'move_up', down: 'move_down', left: 'move_left', right: 'move_right', ok: 'ok', volup: 'vol_up', voldown: 'vol_down', chup: 'ch_up', chdown: 'ch_down' };
const REPEAT = new Set(['move_up', 'move_down', 'move_left', 'move_right', 'vol_up', 'vol_down', 'ch_up', 'ch_down']);
const COLOR_CLS = (c: string) => `fr-c-${c}`;

export default function FloatingRemote(): ReactElement | null {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLButtonElement | null>(null);
  const trigRef = useRef<HTMLElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<Mode>('min');
  const [pos, setPos] = useState<Pos | null>(() => { try { const v = JSON.parse(localStorage.getItem(POS_KEY) ?? 'null') as Pos | null; return v && Number.isFinite(v.x) && Number.isFinite(v.y) ? v : null; } catch { return null; } });
  const [layout, setLayout] = useState<RemoteBtn[]>(loadLayout);
  const [editing, setEditing] = useState(false);
  const [work, setWork] = useState<RemoteBtn[]>([]);
  const [undo, setUndo] = useState<RemoteBtn[][]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [panel, setPanel] = useState<'form' | 'chooser' | null>(null);
  const [side, setSide] = useState<'left' | 'right'>('right');
  const [confirm, setConfirm] = useState<'reset' | null>(null);
  const [readout, setReadout] = useState('Remote ready');
  const [lit, setLit] = useState<Lit>({ play: false, pause: false, stop: false, source: 'none' });
  const [air, setAir] = useState<OnAir>({ title: 'Nothing on air', state: 'STOPPED', canExpand: false, onPlayer: false, where: 'none' });
  const [tip, setTip] = useState<{ id: string; text: string; x: number; y: number } | null>(null);
  const [menu, setMenu] = useState<{ id: string; items: Item[]; x: number; y: number; right: boolean } | null>(null);
  const [help, setHelp] = useState(false);
  const [ghost, setGhost] = useState<{ col: number; row: number; w: number; h: number; ok: boolean } | null>(null);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const bdrag = useRef<{ id: string; sx: number; sy: number; offC: number; offR: number; moved: boolean; old: { col: number; row: number } } | null>(null);
  const say = (t: string) => setReadout(t);
  const list = editing ? work : layout;
  const visible = useMemo(() => list.filter((b) => !b.hidden), [list]);
  const hiddenCount = work.filter((b) => b.hidden).length;

  useEffect(() => trackPages(), []);
  // The small REMOTE button hides while a modal dialog is open (same test LeanBackLayer uses), so it never sits on top of a dialog or its buttons.
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    let raf = 0;
    const check = () => { raf = 0; setCovered(Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'))); };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(check); };
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-modal', 'role'] });
    check();
    return () => { mo.disconnect(); if (raf) cancelAnimationFrame(raf); };
  }, []);
  const clamp = useCallback((p: Pos): Pos => {
    const r = rootRef.current?.getBoundingClientRect();
    const w = r?.width ?? 340, h = r?.height ?? 600;
    return { x: Math.min(Math.max(4, p.x), Math.max(4, window.innerWidth - w - 4)), y: Math.min(Math.max(4, p.y), Math.max(4, window.innerHeight - Math.min(h, window.innerHeight - 8) - 4)) };
  }, []);
  const savePos = (p: Pos) => { try { localStorage.setItem(POS_KEY, JSON.stringify(p)); } catch { /* storage blocked */ } };

  // what is really on air, only while the remote is open
  useEffect(() => {
    if (mode !== 'open') return;
    const tick = () => { const l = readLit(); setLit(l); setAir(readOnAir(l)); };
    tick(); const id = window.setInterval(tick, 700);
    window.addEventListener('hashchange', tick);
    return () => { window.clearInterval(id); window.removeEventListener('hashchange', tick); };
  }, [mode]);
  useEffect(() => { const f = () => setPos((p) => (p ? clamp(p) : p)); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, [clamp]);
  useEffect(() => {
    const clear = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('[data-ajn-remote]')) document.documentElement.removeAttribute('data-ajn-remote-nav'); };
    document.addEventListener('pointerdown', clear, true); return () => document.removeEventListener('pointerdown', clear, true);
  }, []);

  const report = (label: string, r: Result) => say(r.ok ? `${label}: ${r.msg}` : `${label}: ${r.msg}`);
  const fire = (action: ActionKind, target: string, label: string) => report(label, runAction(action, target));

  // ---------- menus ----------
  const openMenu = (id: string, label: string, items: Item[], at?: { x: number; y: number }, from?: HTMLElement | null) => {
    const root = rootRef.current; const el = from ?? (document.activeElement as HTMLElement | null) ?? root;
    if (!root || !el) return;
    trigRef.current = el;
    const rr = root.getBoundingClientRect(); const tr = el.getBoundingClientRect();
    const x = at ? at.x - rr.left : tr.left - rr.left; const y = at ? at.y - rr.top : tr.bottom - rr.top + 4;
    setTip(null); setMenu({ id, items, x, y, right: x > rr.width / 2 });
    say(`${label} menu open`);
  };
  const closeMenu = (refocus = true) => { setMenu(null); if (refocus) window.setTimeout(() => trigRef.current?.focus({ preventScroll: true }), 0); };
  useEffect(() => { if (menu) rootRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true }); }, [menu]);
  useEffect(() => {
    if (!menu) return;
    const out = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.fr-menu')) setMenu(null); };
    document.addEventListener('pointerdown', out, true); return () => document.removeEventListener('pointerdown', out, true);
  }, [menu]);

  // ---------- pressing a button ----------
  const activate = (b: RemoteBtn, el?: HTMLElement | null) => {
    if (b.action === 'menu') {
      const items = (b.menuItems ?? []).map((m) => ({ label: m.label, run: () => fire(m.action, m.target, m.label) }));
      if (!items.length) { say(`${b.label}: this menu has no items yet (press E to edit)`); return; }
      openMenu(b.id, b.label, items, undefined, el); return;
    }
    if (b.action === 'system') return;
    fire(b.action, b.target, b.label);
  };
  const sysPress = (id: string, label: string) => fire('control', SYS_PRESS[id] ?? id, label);
  const rockPress = (t: 'start' | 'pause' | 'stop', label: string) => fire('control', t, label);

  const rep = useRef<{ t?: number; i?: number; fired: boolean }>({ fired: false });
  const stopRep = () => { window.clearTimeout(rep.current.t); window.clearInterval(rep.current.i); };
  const repProps = (target: string, run: () => void) => REPEAT.has(target) ? {
    onPointerDown: () => { rep.current.fired = false; stopRep(); rep.current.t = window.setTimeout(() => { rep.current.fired = true; run(); rep.current.i = window.setInterval(run, 140); }, 450); },
    onPointerUp: stopRep, onPointerLeave: stopRep, onPointerCancel: stopRep,
  } : {};
  const clickGuard = (run: () => void) => () => { if (rep.current.fired) { rep.current.fired = false; return; } run(); };

  // ---------- tooltip ----------
  const showTip = (el: HTMLElement, text: string, id: string) => {
    const root = rootRef.current; if (!root || menu || editing) return;
    const rr = root.getBoundingClientRect(); const r = el.getBoundingClientRect();
    setTip({ id, text, x: Math.min(Math.max(r.left + r.width / 2 - rr.left, 78), rr.width - 78), y: r.top - rr.top - 8 });
  };
  const tipProps = (id: string, text: string) => ({
    'data-fr': id, 'aria-describedby': tip?.id === id ? 'fr-tip' : undefined,
    onPointerEnter: (e: RPE<HTMLElement>) => showTip(e.currentTarget, text, id), onFocus: (e: React.FocusEvent<HTMLElement>) => showTip(e.currentTarget, text, id),
    onPointerLeave: () => setTip((t) => (t?.id === id ? null : t)), onBlur: () => setTip((t) => (t?.id === id ? null : t)),
  });
  const tipText = (b: RemoteBtn) => `${describe(b)}${b.key ? `  [${b.key.toUpperCase()}]` : ''}`;

  // ---------- editing ----------
  const push = (next: RemoteBtn[]) => { setUndo((u) => [...u.slice(-29), cloneLayout(work)]); setWork(next); };
  const startEdit = () => {
    const r = rootRef.current?.getBoundingClientRect();
    setSide(r && r.left > window.innerWidth - r.right ? 'left' : 'right');
    setWork(cloneLayout(layout)); setUndo([]); setSel(null); setPanel(null); setConfirm(null); setMenu(null); setTip(null); setEditing(true);
    say('Editing: drag keys, or click one to change it. Done saves, Cancel discards.');
  };
  const done = () => {
    const bad = checkLayout(work); if (bad) { say(`Cannot save: ${bad}`); return; }
    setLayout(work); saveLayout(work); setEditing(false); setPanel(null); setSel(null); say('Layout saved');
  };
  const cancel = () => { setEditing(false); setPanel(null); setSel(null); setConfirm(null); say('Edit cancelled, layout unchanged'); };
  const doUndo = () => { setUndo((u) => { const last = u[u.length - 1]; if (!last) { say('Nothing to undo'); return u; } setWork(last); say('Undone'); return u.slice(0, -1); }); };
  const moveBtn = (id: string, col: number, row: number, w?: number, h?: number) => {
    const next = cloneLayout(work); const b = next.find((x) => x.id === id); if (!b) return false;
    const old = { col: b.col, row: b.row };
    const n = { col, row, w: w ?? b.w, h: h ?? b.h };
    if (col < 1 || row < 1 || col + n.w - 1 > MAX_COLS || row + n.h - 1 > MAX_ROWS) return false;
    Object.assign(b, n); resolveCollisions(next, b, old);
    if (next.some((x) => !x.hidden && x.col < 1)) return false;
    push(next); return true;
  };
  const addBtn = (k: ActionKind) => {
    if (work.length >= MAX_BUTTONS) { say(`The remote holds at most ${MAX_BUTTONS} buttons`); setPanel(null); return; }
    const spot = findFirstFreeCell(1, 1, work, null); if (!spot) { say('No free space on the grid'); setPanel(null); return; }
    const id = `b_${Date.now().toString(36)}${Math.floor(Math.random() * 99)}`; // an id only, not telemetry
    const nb: RemoteBtn = { id, label: 'NEW', action: k, target: defaultTarget(k), icon: 'none', color: 'gray', col: spot.col, row: spot.row, w: 1, h: 1, key: '' };
    push([...cloneLayout(work), nb]); setSel(id); setPanel('form');
  };
  const saveBtn = (d: RemoteBtn) => {
    const next = cloneLayout(work); const i = next.findIndex((x) => x.id === d.id); if (i < 0) return;
    const old = { col: next[i].col, row: next[i].row };
    const fixed = next[i].action === 'system' ? { ...d, w: next[i].w, h: next[i].h } : d;
    next[i] = fixed;
    if (!fitsInGrid(fixed, next, fixed.id)) resolveCollisions(next, next[i], old);
    push(next); say(`Saved ${d.label}`); setPanel(null);
  };
  const removeBtn = (id: string) => { push(work.filter((b) => b.id !== id)); setSel(null); setPanel(null); say('Button removed'); };
  const hideBtn = (id: string) => { const next = cloneLayout(work); const b = next.find((x) => x.id === id); if (b && b.action === 'system') { b.hidden = true; push(next); setSel(null); setPanel(null); say(`${b.label} hidden. Restore brings it back.`); } };
  const restore = () => {
    const next = cloneLayout(work); let n = 0;
    next.filter((b) => b.hidden).forEach((b) => { const s = findFirstFreeCell(b.w, b.h, next.filter((x) => x !== b), b.id); if (s) { b.col = s.col; b.row = s.row; b.hidden = false; n++; } });
    if (!n) { say(hiddenCount ? 'No free space to restore into' : 'Nothing hidden'); return; }
    push(next); say(`Restored ${n} control${n > 1 ? 's' : ''}`);
  };
  const exportJson = () => {
    const blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' }); const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'ajn-remote-layout.json'; a.click(); window.setTimeout(() => URL.revokeObjectURL(a.href), 1000); say('Layout exported');
  };
  const importFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 200_000) { say('Import refused: the file is too large for a layout.'); return; }
    try {
      const v = JSON.parse(await f.text()) as unknown; const bad = checkLayout(v);
      if (bad) { say(`Import refused: ${bad}`); return; }
      push(v as RemoteBtn[]); setSel(null); setPanel(null); say('Layout imported. Press Done to keep it.');
    } catch { say('Import refused: that is not valid JSON.'); }
  };
  const resetAll = () => { push(defaultLayout()); setConfirm(null); setSel(null); setPanel(null); say('Default layout restored. Press Done to keep it.'); };
  const testBtn = (d: RemoteBtn) => {
    if (d.action === 'menu') { say('Menus open from the remote itself'); return; }
    if (d.action === 'system') { if (d.target === 'start' || d.target === 'pause' || d.target === 'stop') fire('control', d.target, d.label); else say('Use the buttons on the remote'); return; }
    fire(d.action, d.target, d.label);
  };

  // dragging a key in edit mode
  const gridMetrics = () => {
    const g = gridRef.current; if (!g) return null;
    const r = g.getBoundingClientRect(); const cs = getComputedStyle(g); const gap = parseFloat(cs.columnGap) || 0; const rows = Math.max(1, Math.min(MAX_ROWS, Math.max(...visible.map((b) => b.row + b.h - 1), 1) + (editing ? 1 : 0)));
    return { r, gap, colW: (r.width - gap * (MAX_COLS - 1)) / MAX_COLS, rowH: (r.height - gap * (rows - 1)) / rows };
  };
  const cellAt = (m: NonNullable<ReturnType<typeof gridMetrics>>, x: number, y: number) => ({ col: Math.floor((x - m.r.left) / (m.colW + m.gap)) + 1, row: Math.floor((y - m.r.top) / (m.rowH + m.gap)) + 1 });
  const bDown = (e: RPE<HTMLElement>, b: RemoteBtn) => {
    if (!editing) return;
    const m = gridMetrics(); if (!m) return;
    const c = cellAt(m, e.clientX, e.clientY);
    bdrag.current = { id: b.id, sx: e.clientX, sy: e.clientY, offC: c.col - b.col, offR: c.row - b.row, moved: false, old: { col: b.col, row: b.row } };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const bMove = (e: RPE<HTMLElement>) => {
    const d = bdrag.current; if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return;
    d.moved = true;
    const m = gridMetrics(); const b = work.find((x) => x.id === d.id); if (!m || !b) return;
    const c = cellAt(m, e.clientX, e.clientY); const col = c.col - d.offC, row = c.row - d.offR;
    setGhost({ col, row, w: b.w, h: b.h, ok: col >= 1 && row >= 1 && col + b.w - 1 <= MAX_COLS && row + b.h - 1 <= MAX_ROWS });
  };
  const bUp = (_e: RPE<HTMLElement>, b: RemoteBtn) => {
    const d = bdrag.current; bdrag.current = null; const g = ghost; setGhost(null);
    if (!d) return;
    if (!d.moved) { setSel(b.id); setPanel('form'); setConfirm(null); return; }
    if (g?.ok && (g.col !== d.old.col || g.row !== d.old.row)) { if (!moveBtn(d.id, g.col, g.row)) say('That key does not fit there'); else say(`Moved ${b.label}`); } else if (g && !g.ok) say('Outside the grid');
  };

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null; const inside = !!t?.closest('[data-ajn-remote]');
      if (e.ctrlKey || e.metaKey) return;
      if (e.altKey && e.key.startsWith('Arrow') && mode === 'open' && (inside || !isTyping(t))) {
        e.preventDefault();
        const dc = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, dr = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
        if (editing && sel) {
          const b = work.find((x) => x.id === sel); if (!b) return;
          if (e.shiftKey) { if (b.action === 'system') { say('System controls keep their size'); return; } const w = Math.min(2, Math.max(1, b.w + dc)), h = Math.min(2, Math.max(1, b.h + dr)); if (moveBtn(b.id, b.col, b.row, w, h)) say(`${b.label} is now ${w}×${h}`); else say('It does not fit'); }
          else if (moveBtn(b.id, b.col + dc, b.row + dr)) say(`Moved ${b.label}`); else say('It cannot go there');
          return;
        }
        const step = e.shiftKey ? 64 : 16; const r = rootRef.current?.getBoundingClientRect(); if (!r) return;
        const p = clamp({ x: r.left + dc * step, y: r.top + dr * step }); setPos(p); savePos(p); say('Remote moved'); return;
      }
      if (e.altKey || isTyping(t)) return;
      if (e.key === 'Escape' && inside) {
        if (menu) { e.preventDefault(); closeMenu(); } else if (help) { e.preventDefault(); setHelp(false); } else if (panel) { e.preventDefault(); setPanel(null); }
        else if (editing) { e.preventDefault(); say('Press Done to save or Cancel to discard'); }
        else if (mode === 'open') { e.preventDefault(); setMode('min'); window.setTimeout(() => pillRef.current?.focus({ preventScroll: true }), 0); }
        return;
      }
      if ((e.key === 'r' || e.key === 'R') && !e.shiftKey) { e.preventDefault(); if (editing) { say('Finish or cancel the edit first'); return; } setMode((m) => (m === 'open' ? 'min' : 'open')); return; }
      if (mode !== 'open') return;
      if (inside && menu) {
        const items = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []); const i = items.indexOf(t as HTMLElement);
        const f = (n: number) => { e.preventDefault(); items[(n + items.length) % items.length]?.focus(); };
        if (e.key === 'ArrowDown') f(i + 1); else if (e.key === 'ArrowUp') f(i - 1); else if (e.key === 'Home') f(0); else if (e.key === 'End') f(items.length - 1); else if (e.key === 'Tab') closeMenu(false);
        return;
      }
      if (e.shiftKey) return;
      const k = e.key.toLowerCase();
      if (k === 'e') { e.preventDefault(); if (!editing) startEdit(); return; }
      if (editing) return;
      if (k === 'f' && window.location.hash !== '#player' && !e.defaultPrevented) { e.preventDefault(); report('Expand', expandOrMini()); return; }
      if (inside && e.key.startsWith('Arrow')) { e.preventDefault(); const d = e.key.replace('Arrow', '').toLowerCase(); fire('control', `move_${d}`, d[0].toUpperCase() + d.slice(1)); return; }
      if (inside && (e.key === 'Enter' || e.key === ' ')) return; // the focused button handles it
      if (!inside && /^[a-z0-9]$/.test(k) && !e.defaultPrevented) {
        const onWall = !!wallOfHash(window.location.hash);
        if (onWall && /^[1-7]$/.test(k)) return; // wall pages own the digit keys
        const b = visible.find((x) => x.key === k); if (!b) return;
        e.preventDefault();
        if (b.action === 'system') { if (b.target === 'start' || b.target === 'pause' || b.target === 'stop') rockPress(b.target, b.label); return; }
        activate(b, rootRef.current?.querySelector<HTMLElement>(`[data-fr="${b.id}"]`));
      }
    };
    window.addEventListener('keydown', onKey, true); return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, menu, help, panel, editing, sel, work, visible, clamp]);

  // drag the whole remote by its header
  const onDown = (e: RPE) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const r = rootRef.current?.getBoundingClientRect(); if (!r) return;
    drag.current = { dx: e.clientX - r.left, dy: e.clientY - r.top }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); e.preventDefault();
  };
  const onMove = (e: RPE) => { if (drag.current) setPos(clamp({ x: e.clientX - drag.current.dx, y: e.clientY - drag.current.dy })); };
  const onUp = () => { if (drag.current) { drag.current = null; setPos((p) => { if (p) savePos(p); return p; }); } };

  const moreItems = (): Item[] => [
    { label: 'Edit the layout (E)', run: startEdit },
    { label: 'Keyboard shortcuts', run: () => setHelp(true) },
    { label: 'Reset position', run: () => { setPos(null); try { localStorage.removeItem(POS_KEY); } catch { /* storage blocked */ } say('Remote moved back to the corner'); } },
    { label: 'Minimise to the pill', run: () => setMode('min') },
    { label: 'Hide the remote (R brings it back)', run: () => { setMode('off'); say('Remote hidden. Press R to bring it back.'); } },
  ];

  // ---------- rendering of one cell ----------
  const cellStyle = (b: { col: number; row: number; w: number; h: number }): CSSProperties => ({ gridColumn: `${b.col} / span ${b.w}`, gridRow: `${b.row} / span ${b.h}` });
  const editProps = (b: RemoteBtn) => editing ? { onPointerDown: (e: RPE<HTMLElement>) => bDown(e, b), onPointerMove: bMove, onPointerUp: (e: RPE<HTMLElement>) => bUp(e, b), onPointerCancel: () => { bdrag.current = null; setGhost(null); }, 'data-editing': true } : {};
  const selCls = (b: RemoteBtn) => (editing && sel === b.id ? ' is-sel' : '');

  const renderBtn = (b: RemoteBtn): ReactElement => {
    const s = cellStyle(b);
    if (b.action === 'system') return renderSystem(b, s);
    const mark = KIND_MARKS[b.action as Exclude<typeof b.action, 'system'>];
    const k = b.key ? `, key ${b.key.toUpperCase()}` : '';
    return (
      <button type="button" key={b.id} style={s} className={`fr-key ${COLOR_CLS(b.color)}${selCls(b)}${b.h > 1 ? ' fr-tall' : ''}`} data-kind={b.action}
        aria-label={`${b.label}, ${kindShort(b.action)}${k}`} aria-haspopup={b.action === 'menu' ? 'menu' : undefined} aria-expanded={b.action === 'menu' ? menu?.id === b.id : undefined}
        onClick={editing ? (e) => e.preventDefault() : clickGuard(() => activate(b, document.querySelector<HTMLElement>(`[data-fr="${b.id}"]`)))}
        {...repProps(b.action === 'control' ? b.target : '', () => fire(b.action as ActionKind, b.target, b.label))}
        {...tipProps(b.id, tipText(b))} {...editProps(b)}>
        {b.icon !== 'none' && ICONS[b.icon]}<span className="fr-lbl">{b.label}</span>{mark}{b.key && <small className="fr-kcap" aria-hidden>{b.key.toUpperCase()}</small>}
      </button>
    );
  };
  const rockerFor = (b: RemoteBtn, s: CSSProperties, t: 'start' | 'pause' | 'stop'): ReactElement => {
    const on = t === 'start' ? lit.play : t === 'pause' ? lit.pause : lit.stop; const sym = t === 'start' ? '▶' : t === 'pause' ? '⏸︎' : '⏹︎';
    return (
      <button type="button" key={b.id} style={s} role="switch" aria-checked={on} aria-label={`${b.label}, ${on ? 'on' : 'off'}${b.key ? `, key ${b.key.toUpperCase()}` : ''}`} className={`fr-rocker fr-rocker--${t}${on ? ' is-on' : ''}${selCls(b)}`}
        onClick={editing ? (e) => e.preventDefault() : () => rockPress(t, b.label)} {...tipProps(b.id, tipText(b))} {...editProps(b)}>
        <span className="fr-rface"><span className="fr-rsym" aria-hidden>{sym}</span><span className="fr-rstate" aria-hidden>{b.label}</span></span>
      </button>
    );
  };
  const sysKey = (id: string, label: string, face: React.ReactNode, cls: string) => {
    const target = SYS_PRESS[id];
    return (
      <button type="button" key={id} className={`fr-key ${cls}`} aria-label={label} disabled={editing} onClick={clickGuard(() => sysPress(id, label))} {...repProps(target, () => sysPress(id, label))} {...tipProps(`sys-${id}`, label)}>{face}</button>
    );
  };
  function renderSystem(b: RemoteBtn, s: CSSProperties): ReactElement {
    const t = b.target as SysTarget;
    if (t === 'start' || t === 'pause' || t === 'stop') return rockerFor(b, s, t);
    const wrap = (inner: ReactElement, cls: string) => (
      <div key={b.id} style={s} className={`fr-sys ${cls}${selCls(b)}`} role="group" aria-label={b.label} {...editProps(b)}>{inner}{editing && <span className="fr-editcover" aria-hidden />}</div>
    );
    if (t === 'dpad') return wrap(
      <div className="fr-dpad">{sysKey('up', 'Up', '▲', 'fr-d fr-d--up')}{sysKey('left', 'Left', '◀', 'fr-d fr-d--left')}{sysKey('ok', 'OK', <>OK</>, 'fr-d fr-d--ok')}{sysKey('right', 'Right', '▶', 'fr-d fr-d--right')}{sysKey('down', 'Down', '▼', 'fr-d fr-d--down')}</div>, 'fr-sysdpad');
    if (t === 'vol') return wrap(<div className="fr-seesaw">{sysKey('volup', 'Volume up', '+', 'fr-s')}<span className="fr-slbl" aria-hidden>VOL</span>{sysKey('voldown', 'Volume down', '–', 'fr-s')}</div>, 'fr-syssee');
    return wrap(<div className="fr-seesaw">{sysKey('chup', 'Channel up', '+', 'fr-s')}<span className="fr-slbl" aria-hidden>CH</span>{sysKey('chdown', 'Channel down', '–', 'fr-s')}</div>, 'fr-syssee');
  }

  const rows = Math.max(1, Math.min(MAX_ROWS, Math.max(...visible.map((b) => b.row + b.h - 1), 1) + (editing ? 1 : 0)));
  const style: CSSProperties = pos ? { left: pos.x, top: pos.y } : { right: 16, bottom: 96 };
  const selected = work.find((b) => b.id === sel) ?? null;
  const strip = air.where === 'none' ? 'Nothing on air' : `${air.title}`;

  if (mode === 'off') return <p className="sr-only" role="status" aria-live="polite" data-ajn-remote>{readout}</p>;
  if (mode === 'min') return (
    <button ref={pillRef} type="button" className="fr-pill" style={covered ? { display: 'none' } : undefined} data-ajn-remote data-testid="remote-toggle" aria-label="Open the remote control, key R" aria-expanded={false} onClick={() => setMode('open')}>
      <span className="fr-pill__dot" aria-hidden /> REMOTE <kbd>R</kbd>
    </button>
  );
  return (
    <div ref={rootRef} className={`fr${editing ? ' is-editing' : ''}`} role="group" aria-label="Virtual TV remote" data-ajn-remote data-testid="remote" style={style}
      onMouseDown={(e) => { if (!(e.target as HTMLElement).closest('[role="menuitem"], .fr-editor, input, textarea, .fr-bar')) e.preventDefault(); }}
      onContextMenu={(e) => { e.preventDefault(); openMenu('more', 'Actions', moreItems(), { x: e.clientX, y: e.clientY }); }}>
      <div className="fr-head" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <span className="fr-grip" aria-hidden title="Drag to move" />
        <span className="fr-title">{editing ? 'EDIT REMOTE' : 'VIRTUAL TV REMOTE'} <i className={`fr-led${lit.source !== 'none' ? ' is-on' : ''}`} title={`Controls: ${lit.source === 'wall' ? 'wall' : lit.source === 'media' ? 'player' : 'idle'}`} /></span>
        {!editing && <button type="button" className="fr-hbtn" aria-label="Edit the layout, key E" {...tipProps('edit', 'Edit the layout  [E]')} onClick={startEdit}>✎</button>}
        <button type="button" className="fr-hbtn" aria-label="Minimise the remote, key Escape" disabled={editing} onClick={() => setMode('min')} {...tipProps('min', 'Minimise to the pill  [Esc]')}>–</button>
        <button type="button" className="fr-hbtn" aria-label="Hide the remote, press R to bring it back" disabled={editing} onClick={() => { setMode('off'); say('Remote hidden. Press R to bring it back.'); }} {...tipProps('exit', 'Hide it until R is pressed')}>✕</button>
        <button type="button" className="fr-hbtn" aria-haspopup="menu" aria-expanded={menu?.id === 'more'} aria-label="More actions" onClick={() => openMenu('more', 'Actions', moreItems())} {...tipProps('more', 'Edit, shortcuts, reset, hide')}>⋮</button>
      </div>

      <div className="fr-body">
        <div className="fr-now" role="group" aria-label="Now playing">
          <span className={`fr-nstate fr-nstate--${air.state.toLowerCase()}`}>{air.where === 'none' ? 'IDLE' : air.state}</span>
          <span className="fr-ntitle" title={strip}>{strip}</span>
          <button type="button" className="fr-nbtn" disabled={editing || (!air.canExpand && !air.onPlayer)} aria-label={air.onPlayer ? 'Back to the mini player' : 'Open the full Player'} onClick={() => report('Expand', expandOrMini())}>{air.onPlayer ? 'MINI' : 'EXPAND'}</button>
        </div>
        <div ref={gridRef} className="fr-grid" style={{ gridTemplateRows: `repeat(${rows}, var(--fr-row))` }} role="group" aria-label="Remote buttons">
          {visible.map(renderBtn)}
          {ghost && <div className={`fr-ghost${ghost.ok ? '' : ' is-bad'}`} style={cellStyle(ghost)} aria-hidden />}
        </div>
        {editing && (
          <div className="fr-bar" role="toolbar" aria-label="Edit tools">
            <button type="button" className="fr-edbtn" onClick={() => { setPanel('chooser'); setSel(null); }}>+ Add</button>
            <button type="button" className="fr-edbtn" disabled={!undo.length} onClick={doUndo}>Undo</button>
            <button type="button" className="fr-edbtn" disabled={!hiddenCount} onClick={restore}>Restore{hiddenCount ? ` (${hiddenCount})` : ''}</button>
            <button type="button" className="fr-edbtn" onClick={() => fileRef.current?.click()}>Import</button>
            <button type="button" className="fr-edbtn" onClick={exportJson}>Export</button>
            <button type="button" className="fr-edbtn fr-danger" onClick={() => setConfirm('reset')}>Reset</button>
            <button type="button" className="fr-edbtn" onClick={cancel}>Cancel</button>
            <button type="button" className="fr-edbtn fr-save" onClick={done}>Done</button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = ''; }} />
            {confirm === 'reset' && <div className="fr-confirm" role="alertdialog" aria-label="Reset layout"><p>Put every key back to the default layout? (Done still has to be pressed to keep it.)</p><div className="fr-btnrow"><button type="button" className="fr-edbtn" onClick={() => setConfirm(null)}>Cancel</button><button type="button" className="fr-edbtn fr-danger" autoFocus onClick={resetAll}>Reset</button></div></div>}
          </div>
        )}
        <p className="fr-readout" role="status" aria-live="polite" data-testid="remote-readout">{readout}</p>
      </div>

      {editing && panel && (
        <div className={`fr-sidewrap fr-side--${side}`}>
          <RemoteEditor mode={panel === 'chooser' ? 'chooser' : 'form'} btn={selected} layout={work} onChoose={addBtn} onSave={saveBtn} onRemove={() => selected && removeBtn(selected.id)} onHide={() => selected && hideBtn(selected.id)} onTest={testBtn} onClose={() => setPanel(null)} />
        </div>
      )}
      {tip && <div id="fr-tip" role="tooltip" className="fr-tip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>}
      {menu && (
        <div className="fr-menu" role="menu" aria-label={menu.id === 'more' ? 'Remote actions' : 'Remote menu'} style={menu.right ? { right: Math.max(4, (rootRef.current?.clientWidth ?? 340) - menu.x - 8), top: menu.y } : { left: menu.x, top: menu.y }}>
          {menu.items.map((it) => <button key={it.label} type="button" role="menuitem" tabIndex={-1} onClick={() => { const run = it.run; setMenu(null); run(); }}>{it.label}</button>)}
        </div>
      )}
      {help && (
        <div className="fr-help" role="region" aria-label="Remote keyboard shortcuts">
          <h2>Keyboard</h2>
          <dl>{KEYS_HELP.map(([k, d]) => <div key={k}><dt>{k}</dt><dd>{d}</dd></div>)}</dl>
          <button type="button" className="fr-key" onClick={() => setHelp(false)} autoFocus>Close</button>
        </div>
      )}
    </div>
  );
}
