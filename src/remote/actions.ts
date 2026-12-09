// Configurable remote: what a button really does. Every action reports exactly what happened (or why nothing did); nothing is simulated.
// GO: change page. TUNE: wall station = open that wall (the wall is the player); radio preset = start in the mini player, page unchanged.
// CONTROL: start/pause/stop on the wall rockers or the playing media element, plus the same arrow/OK/vol/ch steps the keyboard uses.
import { playingMedia, runStep } from '../components/LeanBackLayer';
import { remotePlan, type RemoteId } from '../leanback/leanNav';
import { WALL_STATIONS, isWallStation } from '../walls/stations';
import { requestRadioTune } from '../utils/radioDock';
import { loadRadioPresets, isPresetSlot } from '../utils/radioPresets';
import { destLabel, type ActionKind } from './layout';

export interface Result { ok: boolean; msg: string }
const ok = (msg: string): Result => ({ ok: true, msg });
const no = (msg: string): Result => ({ ok: false, msg });

export const currentHash = (): string => window.location.hash;
/** the wall station of the current page, if it is one (ignores a ?query) */
export function wallOfHash(hash: string): (typeof WALL_STATIONS)[number] | undefined {
  const id = hash.replace(/^#/, '').split('?')[0];
  return isWallStation(id) ? WALL_STATIONS.find((s) => s.id === id) : undefined;
}
/** the next / previous wall station (wraps); used by CH+ / CH- while a wall is on screen */
export function adjacentWall(hash: string, step: 1 | -1): (typeof WALL_STATIONS)[number] | undefined {
  const cur = wallOfHash(hash); if (!cur) return undefined;
  const i = WALL_STATIONS.findIndex((s) => s.id === cur.id);
  return WALL_STATIONS[(i + step + WALL_STATIONS.length) % WALL_STATIONS.length];
}

// ---- page memory, so "Mini" can return to the page the viewer came from ----
let lastPage = '';
export function trackPages(): () => void {
  const on = () => { const h = window.location.hash; if (h !== '#player') lastPage = h; };
  on(); window.addEventListener('hashchange', on);
  return () => window.removeEventListener('hashchange', on);
}

// ---- what is on air (read from the screen; no copy of app state) ----
const wallRocker = (kind: 'play' | 'pause' | 'stop'): HTMLButtonElement | null =>
  Array.from(document.querySelectorAll<HTMLButtonElement>(`.rk-bezel--${kind}`)).find((el) => el.getClientRects().length > 0) ?? null;
export interface Lit { play: boolean; pause: boolean; stop: boolean; source: 'wall' | 'media' | 'none' }
export function readLit(): Lit {
  const wp = wallRocker('play'), wa = wallRocker('pause'), ws = wallRocker('stop');
  if (wp || wa || ws) return { play: wp?.getAttribute('aria-checked') === 'true', pause: wa?.getAttribute('aria-checked') === 'true', stop: ws?.getAttribute('aria-checked') === 'true', source: 'wall' };
  const m = playingMedia();
  if (m) return { play: !m.paused, pause: m.paused && !!m.currentSrc, stop: false, source: 'media' };
  return { play: false, pause: false, stop: false, source: 'none' };
}
export interface OnAir { title: string; state: 'START' | 'PAUSED' | 'STOPPED'; canExpand: boolean; onPlayer: boolean; where: 'wall' | 'mini' | 'none' }
export function readOnAir(lit: Lit): OnAir {
  const hash = currentHash(); const onPlayer = hash === '#player';
  const wall = wallOfHash(hash);
  const mini = document.querySelector<HTMLElement>('[aria-label^="Open full player: "]')?.getAttribute('aria-label')?.replace('Open full player: ', '').trim();
  const state: OnAir['state'] = lit.play ? 'START' : lit.pause ? 'PAUSED' : 'STOPPED';
  if (wall) return { title: wall.title, state, canExpand: false, onPlayer, where: 'wall' };
  if (mini || playingMedia()) return { title: mini || 'Now playing', state: state === 'STOPPED' ? 'PAUSED' : state, canExpand: true, onPlayer, where: 'mini' };
  return { title: 'Nothing on air', state: 'STOPPED', canExpand: onPlayer, onPlayer, where: 'none' };
}

// ---- actions ----
function go(target: string): Result {
  const h = target === 'home' ? '' : target;
  if (window.location.hash === h || (h === '' && (window.location.hash === '' || window.location.hash === '#'))) return ok(`Already on ${destLabel('go', target)}`);
  window.location.hash = h;
  return ok(`Opened ${destLabel('go', target)}`);
}

function rock(kind: 'play' | 'pause' | 'stop'): Result {
  const w = wallRocker(kind);
  if (w) { if (w.disabled) return no(kind === 'play' ? 'Already on air' : kind === 'pause' ? 'Start a clip first' : 'Already stopped'); w.click(); return ok(kind === 'play' ? 'Start' : kind === 'pause' ? 'Pause' : 'Stop'); }
  const m = playingMedia();
  if (!m) return no('Nothing to control on this page');
  if (kind === 'play') { if (!m.paused) return no('Already playing'); void m.play().catch(() => undefined); return ok('Start'); }
  if (m.paused) return no(kind === 'pause' ? 'Already paused' : 'Already stopped');
  m.pause(); return ok(kind === 'stop' ? 'Paused (no wall on screen)' : 'Pause');
}

export function expandOrMini(): Result {
  const hash = currentHash();
  if (hash === '#player') { window.location.hash = lastPage || ''; return ok('Back to the mini player'); }
  const air = readOnAir(readLit());
  if (air.where === 'wall') return no(`${air.title} is already full size`);
  if (!air.canExpand) return no('Nothing on air to expand');
  window.location.hash = '#player'; return ok('Opened the full Player');
}

function tune(target: string): Result {
  if (target.startsWith('wall:')) {
    const id = target.slice(5); const st = WALL_STATIONS.find((s) => s.id === id);
    if (!st) return no('Unknown wall station');
    if (wallOfHash(currentHash())?.id === st.id) return ok(`Already on ${st.title}`);
    window.location.hash = `#${st.id}`; return ok(`Opened the ${st.title} wall`);
  }
  if (target.startsWith('radio:')) {
    const slot = Number(target.slice(6));
    if (!isPresetSlot(slot)) return no('Unknown radio preset');
    const p = loadRadioPresets()[slot];
    if (!p) return no(`Radio preset ${slot} is empty (save a station to it in Listen)`);
    const air = readOnAir(readLit());
    if (air.where === 'mini' && air.title === p.title) return expandOrMini();      // same preset again: open the full Player
    requestRadioTune({ slot });
    return ok(`Tuning ${p.title} (mini player)`);
  }
  return no('Unknown station');
}

const PLAN_IDS: Record<string, RemoteId> = { vol_up: 'volup', vol_down: 'voldown', mute: 'mute', ok: 'ok', back: 'back', move_up: 'up', move_down: 'down', move_left: 'left', move_right: 'right', ch_up: 'chup', ch_down: 'chdown' };
const PLAN_NAME: Record<string, string> = { vol_up: 'Volume up', vol_down: 'Volume down', mute: 'Mute', ok: 'OK', back: 'Back', move_up: 'Up', move_down: 'Down', move_left: 'Left', move_right: 'Right', ch_up: 'Channel up', ch_down: 'Channel down' };

function jumpNow(): Result {
  const el = document.querySelector<HTMLElement>('[data-on-air="true"], .mg-cell.is-now');
  if (!el) return no('Jump to now works in the TV Guide and Main Guide');
  document.documentElement.setAttribute('data-ajn-remote-nav', '1');
  el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'center', inline: 'center' });
  return ok('Jumped to what is on air now');
}

function control(target: string): Result {
  if (target === 'start') return rock('play');
  if (target === 'pause') return rock('pause');
  if (target === 'stop') return rock('stop');
  if (target === 'expand') return expandOrMini();
  if (target === 'jump_now') return jumpNow();
  if (target === 'ch_up' || target === 'ch_down') {
    const next = adjacentWall(currentHash(), target === 'ch_up' ? 1 : -1);   // on a wall, CH moves between stations
    if (next) { window.location.hash = `#${next.id}`; return ok(`Channel: ${next.title}`); }
  }
  const id = PLAN_IDS[target]; if (!id) return no('Unknown action');
  const m = playingMedia();
  const note = runStep(remotePlan(id, { hash: window.location.hash, hasMedia: !!m, isVideo: m?.tagName === 'VIDEO' }));
  return note ? no(note) : ok(PLAN_NAME[target]);
}

export function runAction(action: ActionKind, target: string): Result {
  return action === 'go' ? go(target) : action === 'tune' ? tune(target) : control(target);
}
