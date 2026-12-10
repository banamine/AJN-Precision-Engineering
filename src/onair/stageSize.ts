/* The stage fills its box edge to edge at any shape. Layout runs in a virtual space that has the same shape as the box and
 * a short side of 1080 (tall boxes: 1920 wide) so fonts keep their 16:9 proportions; CSS --u = min(width/1920, height/1080) scales it to pixels. */
export interface StageSize { w: number; h: number; portrait?: boolean }
const WIDE = 16 / 9;
export const PORTRAIT_W = 1080;
const PORTRAIT_BELOW = 0.85;
export const isPortraitSize = (v: StageSize): boolean => !!v.portrait;
/** Smallest pixels-per-design-unit we accept: below it text is unreadable (22 design px * 0.6 = 13 px), so a small box gets a smaller design space instead (up to 2x bigger). */
export const MIN_PX_PER_UNIT = 0.6;
export const MAX_ZOOM = 2;
function baseVirtualSize(boxW: number, boxH: number): StageSize {
  if (!(boxW > 0) || !(boxH > 0)) return { w: 1920, h: 1080 };
  const raw = boxW / boxH;
  // Phone held upright: its own 1080-wide design space (text scales with the width, so it stays readable). See isPortraitSize.
  if (raw < PORTRAIT_BELOW) return { w: PORTRAIT_W, h: Math.round(PORTRAIT_W / Math.max(0.4, raw)), portrait: true };
  const aspect = Math.min(4, Math.max(0.9, raw));                 // clamp absurd shapes
  return aspect >= WIDE ? { w: Math.round(1080 * aspect), h: 1080 } : { w: 1920, h: Math.round(1920 / aspect) };
}

/** Small box (phone, short preview window): shrink the design space so text and controls come out bigger; whatever then no longer fits is clipped by the frame, not squeezed. */
export function stageVirtualSize(boxW: number, boxH: number): StageSize {
  const v = baseVirtualSize(boxW, boxH);
  if (!(boxW > 0) || !(boxH > 0)) return v;
  const px = Math.min(boxW / v.w, boxH / v.h);
  const z = Math.min(MAX_ZOOM, Math.max(1, MIN_PX_PER_UNIT / px));
  if (z <= 1.001) return v;
  return { w: Math.round(v.w / z), h: Math.round(v.h / z), ...(v.portrait ? { portrait: true } : {}) };
}
