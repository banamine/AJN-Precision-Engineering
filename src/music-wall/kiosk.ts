/* Kiosk mode flag for the Music Wall: ?kiosk=1 (before or after the #). Anything else = off. */
/** kiosk mode is requested with ?kiosk=1 (before or after the #). */
export function readKiosk(search: string, hash: string): boolean {
  const q = (s: string) => new URLSearchParams(s.startsWith('?') ? s.slice(1) : s).get('kiosk') === '1';
  const i = hash.indexOf('?');
  return q(search) || (i >= 0 && q(hash.slice(i)));
}
