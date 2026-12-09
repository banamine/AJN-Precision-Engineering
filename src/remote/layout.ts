// Configurable remote: the layout model. Pure (no React, no DOM): kinds, the FIXED destination lists, the default layout, grid maths and import validation.
// Every target a button can hold must be in one of the fixed lists below, so an imported layout can never point the remote at anything else.
import { WALL_STATIONS } from '../walls/stations';

export type Kind = 'go' | 'tune' | 'control' | 'menu' | 'system';
export type ActionKind = 'go' | 'tune' | 'control';
export type SysTarget = 'start' | 'pause' | 'stop' | 'dpad' | 'vol' | 'ch';
export const COLORS = ['gray', 'red', 'green', 'yellow', 'blue', 'amber', 'purple', 'teal'] as const;
export type Color = (typeof COLORS)[number];
export const ICON_IDS = ['none', 'guide', 'home', 'back', 'audio', 'video', 'search', 'menu', 'tv', 'star', 'bolt', 'expand'] as const;
export type IconId = (typeof ICON_IDS)[number];

export interface MenuItem { label: string; action: ActionKind; target: string }
export interface RemoteBtn {
  id: string; label: string; action: Kind; target: string; icon: IconId; color: Color;
  col: number; row: number; w: number; h: number; key: string; menuItems?: MenuItem[]; hidden?: boolean;
}
export interface Dest { label: string; target: string }

export const MAX_COLS = 6;
export const MAX_ROWS = 24;
export const MAX_BUTTONS = 60;
export const MAX_MENU_ITEMS = 6;
export const LABEL_MAX = 20;
/** keys the remote itself owns: R show/minimise, E edit, F expand (F is left to the Player page on #player, where it means full screen) */
export const RESERVED_KEYS = ['r', 'e', 'f'] as const;

export const KIND_INFO: Record<ActionKind | 'menu', { short: string; label: string; desc: string }> = {
  go: { short: 'GO', label: 'Go to a page', desc: 'Changes the page only. Nothing starts playing.' },
  tune: { short: 'TUNE', label: 'Tune in place', desc: 'Wall station: opens that wall. Radio preset: starts in the mini player and stays on this page; press again to open the full Player.' },
  control: { short: 'CTRL', label: 'Control playback', desc: 'Acts on whatever is playing or focused right now.' },
  menu: { short: 'MENU', label: 'Open a menu', desc: 'Opens a list of up to 6 GO, TUNE or CONTROL items.' },
};

export const GO_DESTINATIONS: Dest[] = [
  { label: 'Discover', target: 'home' }, { label: 'Live TV Guide', target: '#tv-guide' }, { label: 'Main Guide View', target: '#main-guide' }, { label: 'Player', target: '#player' },
  { label: 'News', target: '#news' }, { label: 'News Cube', target: '#news-cube' }, { label: 'Listen', target: '#radio' }, { label: 'On Air', target: '#on-air' },
  { label: 'Walls', target: '#walls' }, { label: 'Shows', target: '#shows' }, { label: 'Archive Vault', target: '#library' }, { label: 'History', target: '#history' },
  { label: 'Watch Later', target: '#watch-later' }, { label: 'Weather', target: '#weather' }, { label: 'Declassified', target: '#desk' }, { label: 'Search', target: '#search' },
];
export const RADIO_SLOTS = [1, 2, 3, 4, 5] as const;
export const TUNE_DESTINATIONS: Dest[] = [
  ...WALL_STATIONS.map((s) => ({ label: s.title, target: `wall:${s.id}` })),
  ...RADIO_SLOTS.map((n) => ({ label: `Radio preset ${n}`, target: `radio:${n}` })),
];
export const CONTROL_ACTIONS: Dest[] = [
  { label: 'Start', target: 'start' }, { label: 'Pause', target: 'pause' }, { label: 'Stop', target: 'stop' },
  { label: 'Volume up', target: 'vol_up' }, { label: 'Volume down', target: 'vol_down' }, { label: 'Mute', target: 'mute' },
  { label: 'Channel up', target: 'ch_up' }, { label: 'Channel down', target: 'ch_down' },
  { label: 'OK', target: 'ok' }, { label: 'Back', target: 'back' }, { label: 'Jump to now', target: 'jump_now' },
  { label: 'Move up', target: 'move_up' }, { label: 'Move down', target: 'move_down' }, { label: 'Move left', target: 'move_left' }, { label: 'Move right', target: 'move_right' },
  { label: 'Expand / Mini', target: 'expand' },
];
export const SYSTEM_TARGETS: SysTarget[] = ['start', 'pause', 'stop', 'dpad', 'vol', 'ch'];
export const SYSTEM_SIZE: Record<SysTarget, { w: number; h: number }> = { start: { w: 2, h: 1 }, pause: { w: 2, h: 1 }, stop: { w: 2, h: 1 }, dpad: { w: 2, h: 2 }, vol: { w: 1, h: 2 }, ch: { w: 1, h: 2 } };

export const destList = (a: ActionKind): Dest[] => (a === 'go' ? GO_DESTINATIONS : a === 'tune' ? TUNE_DESTINATIONS : CONTROL_ACTIONS);
export const destLabel = (a: ActionKind, target: string): string => destList(a).find((d) => d.target === target)?.label ?? target;
export const defaultTarget = (a: ActionKind): string => destList(a)[0].target;
export const kindShort = (a: Kind): string => (a === 'system' ? 'CTRL' : KIND_INFO[a].short);

export function describe(b: Pick<RemoteBtn, 'action' | 'target' | 'menuItems'>): string {
  if (b.action === 'go') return `Go to page: ${destLabel('go', b.target)}`;
  if (b.action === 'tune') return `Tune in place: ${destLabel('tune', b.target)}`;
  if (b.action === 'control') return `Control: ${destLabel('control', b.target)}`;
  if (b.action === 'menu') return `Open menu (${b.menuItems?.length ?? 0} items)`;
  return ({ start: 'Start or resume', pause: 'Pause or resume', stop: 'Stop playback', dpad: 'D-pad: arrows and OK', vol: 'Volume up / down', ch: 'Channel up / down' } as Record<string, string>)[b.target] ?? b.target;
}

const sys = (id: string, label: string, target: SysTarget, col: number, row: number, color: Color, key = ''): RemoteBtn => ({ id, label, action: 'system', target, icon: 'none', color, col, row, ...SYSTEM_SIZE[target], key });
const btn = (id: string, label: string, action: ActionKind, target: string, col: number, row: number, color: Color = 'gray', icon: IconId = 'none', key = ''): RemoteBtn => ({ id, label, action, target, icon, color, col, row, w: 1, h: 1, key });
const menu = (id: string, label: string, col: number, row: number, items: MenuItem[], icon: IconId = 'none'): RemoteBtn => ({ id, label, action: 'menu', target: '', icon, color: 'gray', col, row, w: 1, h: 1, key: '', menuItems: items });
const mi = (label: string, action: ActionKind, target: string): MenuItem => ({ label, action, target });

export function defaultLayout(): RemoteBtn[] {
  const wc: Color[] = ['red', 'green', 'yellow', 'blue', 'purple', 'teal', 'amber'];
  const wallPos = [[2, 4], [3, 4], [4, 4], [5, 4], [2, 5], [3, 5], [4, 5]];
  const walls = WALL_STATIONS.map((s, i) => btn(`b_w${i + 1}`, s.title === 'News Desk' ? 'NEWS DESK' : s.label, 'tune', `wall:${s.id}`, wallPos[i][0], wallPos[i][1], wc[i], 'none', String(i + 1)));
  return [
    sys('sys_start', 'START', 'start', 1, 1, 'green', 'p'), sys('sys_pause', 'PAUSE', 'pause', 3, 1, 'amber', 'o'), sys('sys_stop', 'STOP', 'stop', 5, 1, 'red', 's'),
    btn('b_guide', 'GUIDE', 'go', '#tv-guide', 1, 2, 'gray', 'guide', 'g'), btn('b_mainguide', 'MAIN GUIDE', 'go', '#main-guide', 2, 2, 'gray', 'tv'),
    sys('sys_dpad', 'D-PAD', 'dpad', 3, 2, 'gray'), btn('b_home', 'HOME', 'go', 'home', 5, 2, 'gray', 'home', 'h'), btn('b_back', 'BACK', 'control', 'back', 6, 2, 'gray', 'back'),
    menu('b_sections', 'SECTIONS', 1, 3, [mi('Discover', 'go', 'home'), mi('Walls', 'go', '#walls'), mi('News', 'go', '#news'), mi('News Cube', 'go', '#news-cube'), mi('Archive Vault', 'go', '#library'), mi('Weather', 'go', '#weather')], 'menu'),
    btn('b_shows', 'SHOWS', 'go', '#shows', 2, 3, 'gray', 'star'), btn('b_expand', 'EXPAND', 'control', 'expand', 5, 3, 'gray', 'expand'), btn('b_search', 'SEARCH', 'go', '#search', 6, 3, 'gray', 'search'),
    sys('sys_vol', 'VOL', 'vol', 1, 4, 'gray'), ...walls, sys('sys_ch', 'CH', 'ch', 6, 4, 'gray'), btn('b_mute', 'MUTE', 'control', 'mute', 5, 5, 'gray'),
    btn('b_listen', 'LISTEN', 'go', '#radio', 1, 6, 'gray', 'audio'), btn('b_onair', 'ON AIR', 'go', '#on-air', 2, 6, 'gray', 'bolt'),
    btn('b_radio1', 'RADIO 1', 'tune', 'radio:1', 3, 6, 'gray'), btn('b_radio2', 'RADIO 2', 'tune', 'radio:2', 4, 6, 'gray'),
    menu('b_audio_menu', 'AUDIO ▾', 5, 6, [mi('Listen', 'go', '#radio'), mi('On Air', 'go', '#on-air'), mi('Music Wall', 'tune', 'wall:music-wall'), mi('Radio preset 1', 'tune', 'radio:1'), mi('Mute', 'control', 'mute')]),
    menu('b_video_menu', 'VIDEO ▾', 6, 6, [mi('Player', 'go', '#player'), mi('Live TV Guide', 'go', '#tv-guide'), mi('Watch Later', 'go', '#watch-later'), mi('History', 'go', '#history')]),
  ];
}

// ---- grid maths ----
type Cell = { col: number; row: number; w: number; h: number };
export const cellsOverlap = (a: Cell, b: Cell): boolean => !(a.col + a.w <= b.col || b.col + b.w <= a.col || a.row + a.h <= b.row || b.row + b.h <= a.row);
export function fitsInGrid(item: Cell, list: readonly RemoteBtn[], ignoreId: string | null): boolean {
  if (item.col < 1 || item.row < 1 || item.col + item.w - 1 > MAX_COLS || item.row + item.h - 1 > MAX_ROWS) return false;
  return !list.some((o) => !o.hidden && o.id !== ignoreId && cellsOverlap(item, o));
}
export function findFirstFreeCell(w: number, h: number, list: readonly RemoteBtn[], ignoreId: string | null): { col: number; row: number } | null {
  for (let r = 1; r <= MAX_ROWS - h + 1; r++) for (let c = 1; c <= MAX_COLS - w + 1; c++) if (fitsInGrid({ col: c, row: r, w, h }, list, ignoreId)) return { col: c, row: r };
  return null;
}
/** After `moved` was dropped on `list` (same array, already updated): a one-for-one swap of equal sizes trades places, anything else re-homes the displaced keys to the first free cells. Mutates `list`. */
export function resolveCollisions(list: RemoteBtn[], moved: RemoteBtn, oldPos?: { col: number; row: number }): void {
  const hit = list.filter((b) => !b.hidden && b.id !== moved.id && cellsOverlap(moved, b));
  if (!hit.length) return;
  if (hit.length === 1 && oldPos && hit[0].w === moved.w && hit[0].h === moved.h) {
    const keep = { col: hit[0].col, row: hit[0].row };
    hit[0].col = oldPos.col; hit[0].row = oldPos.row;
    if (fitsInGrid(hit[0], list, hit[0].id)) return;
    hit[0].col = keep.col; hit[0].row = keep.row;
  }
  hit.forEach((h) => { h.col = -99; h.row = -99; });
  hit.forEach((h) => { const s = findFirstFreeCell(h.w, h.h, list, h.id); if (s) { h.col = s.col; h.row = s.row; } else h.hidden = true; });
}

// ---- validation (import and load): every rule gives its exact reason ----
const inList = (a: ActionKind, t: unknown): boolean => typeof t === 'string' && destList(a).some((d) => d.target === t);
export function validateLayout(arr: unknown): string | null {
  if (!Array.isArray(arr) || arr.length === 0) return 'The layout must be a non-empty list of buttons.';
  if (arr.length > MAX_BUTTONS) return `Too many buttons (${arr.length}); the limit is ${MAX_BUTTONS}.`;
  const ids = new Set<string>(); const placed: RemoteBtn[] = [];
  for (let i = 0; i < arr.length; i++) {
    const b = arr[i] as Record<string, unknown> | null;
    if (!b || typeof b !== 'object' || Array.isArray(b)) return `Item ${i + 1} is not a button.`;
    if (typeof b.id !== 'string' || !/^[\w-]{1,40}$/.test(b.id)) return `Item ${i + 1} needs an id (letters, digits, - or _).`;
    if (ids.has(b.id)) return `Duplicate id "${b.id}".`;
    ids.add(b.id);
    const name = typeof b.label === 'string' ? b.label : b.id;
    if (typeof b.label !== 'string' || !b.label.trim() || b.label.length > LABEL_MAX) return `Button "${b.id}" needs a label of 1 to ${LABEL_MAX} characters.`;
    const a = b.action;
    if (a === 'link') return `Button "${name}": links are not allowed in the remote.`;
    if (a !== 'go' && a !== 'tune' && a !== 'control' && a !== 'menu' && a !== 'system') return `Button "${name}" has an unknown kind "${String(a)}".`;
    if (a === 'system') { if (!SYSTEM_TARGETS.includes(b.target as SysTarget)) return `Button "${name}" has an unknown system control "${String(b.target)}".`; }
    else if (a === 'menu') {
      const items = b.menuItems;
      if (!Array.isArray(items) || items.length > MAX_MENU_ITEMS) return `Menu "${name}" must have 0 to ${MAX_MENU_ITEMS} items.`;
      for (const it of items as Array<Record<string, unknown>>) {
        if (!it || typeof it.label !== 'string' || !it.label.trim() || it.label.length > LABEL_MAX) return `Menu "${name}" has an item with a bad label.`;
        if (it.action !== 'go' && it.action !== 'tune' && it.action !== 'control') return `Menu "${name}", item "${it.label}": unknown kind.`;
        if (!inList(it.action, it.target)) return `Menu "${name}", item "${it.label}": "${String(it.target)}" is not an allowed destination.`;
      }
    } else if (!inList(a, b.target)) return `Button "${name}": "${String(b.target)}" is not an allowed ${a === 'go' ? 'page' : a === 'tune' ? 'station' : 'action'}.`;
    if (!COLORS.includes(b.color as Color)) return `Button "${name}" has an unknown colour "${String(b.color)}".`;
    if (!ICON_IDS.includes(b.icon as IconId)) return `Button "${name}" has an unknown icon "${String(b.icon)}".`;
    if (typeof b.key !== 'string' || !/^[a-z0-9]?$/.test(b.key) || (RESERVED_KEYS as readonly string[]).includes(b.key)) return `Button "${name}": the shortcut must be one letter or digit, not R, E or F.`;
    const [w, h, col, row] = [b.w, b.h, b.col, b.row];
    if (!Number.isInteger(w) || !Number.isInteger(h) || ![1, 2].includes(w as number) || ![1, 2].includes(h as number)) return `Button "${name}" has a bad size (${String(w)}x${String(h)}).`;
    if (a === 'system') { const s = SYSTEM_SIZE[b.target as SysTarget]; if (w !== s.w || h !== s.h) return `System control "${name}" must stay ${s.w}x${s.h}.`; }
    if (!Number.isInteger(col) || !Number.isInteger(row) || (col as number) < 1 || (row as number) < 1 || (col as number) + (w as number) - 1 > MAX_COLS || (row as number) + (h as number) - 1 > MAX_ROWS) return `Button "${name}" is outside the ${MAX_COLS}-column grid.`;
    if (b.hidden !== undefined && b.hidden !== true) return `Button "${name}": hidden must be true or left out.`;
    if (b.hidden === true && a !== 'system') return `Button "${name}": only system controls can be hidden.`;
    const cur = b as unknown as RemoteBtn;
    if (!cur.hidden) { const clash = placed.find((p) => cellsOverlap(p, cur)); if (clash) return `"${name}" overlaps "${clash.label}".`; placed.push(cur); }
  }
  const keys = new Map<string, string>();
  for (const b of arr as RemoteBtn[]) if (!b.hidden && b.key) { const o = keys.get(b.key); if (o) return `Shortcut "${b.key.toUpperCase()}" is used by both "${o}" and "${b.label}".`; keys.set(b.key, b.label); }
  return null;
}
export const cloneLayout = (l: readonly RemoteBtn[]): RemoteBtn[] => JSON.parse(JSON.stringify(l)) as RemoteBtn[];
