/**
 * Zoom and pan of the outline on screen (functional spec §5.1: "zoom and pan for precision; drag to
 * adjust"). Pure functions marked as worklets, so gestures run them on the UI thread and Node tests
 * run them as they are. Screen point = translate + scale × content point; the content is the outline
 * drawn at scale 1 in a box of `width` × `height` points.
 */

export interface Viewport {
  scale: number;
  tx: number;
  ty: number;
}

export interface Box {
  width: number;
  height: number;
}

export const MIN_SCALE = 1;
export const MAX_SCALE = 6;
/** Zoom buttons step (every gesture also has a button, MA11 a; MOB-BODY-11). */
export const ZOOM_STEP = 1.5;
/** Half of the 44 pt touch target a mark has on screen at any zoom (WCAG 2.5.8, iOS 44 pt). */
export const MARK_HIT_RADIUS = 22;
/** How far a press may move before it is a drag rather than a tap. */
export const TAP_SLOP = 10;

export const IDENTITY: Viewport = { scale: 1, tx: 0, ty: 0 };

export function clampScale(s: number): number {
  'worklet';
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));
}

/** Keeps the zoomed outline covering the box: no empty margin can be panned into view. */
export function clampViewport(v: Viewport, box: Box): Viewport {
  'worklet';
  const scale = clampScale(v.scale);
  const minX = box.width - box.width * scale;
  const minY = box.height - box.height * scale;
  return { scale, tx: Math.min(0, Math.max(minX, v.tx)), ty: Math.min(0, Math.max(minY, v.ty)) };
}

/** Zooms to `scale`, keeping the content under the screen point (fx, fy) in place. */
export function zoomAround(start: Viewport, scale: number, fx: number, fy: number, box: Box): Viewport {
  'worklet';
  const s = clampScale(scale);
  const cx = (fx - start.tx) / start.scale;
  const cy = (fy - start.ty) / start.scale;
  return clampViewport({ scale: s, tx: fx - s * cx, ty: fy - s * cy }, box);
}

/** The zoom buttons: zoom about the centre of the box. */
export function zoomStep(v: Viewport, direction: 1 | -1, box: Box): Viewport {
  'worklet';
  const target = direction > 0 ? v.scale * ZOOM_STEP : v.scale / ZOOM_STEP;
  return zoomAround(v, target, box.width / 2, box.height / 2, box);
}

export function panBy(start: Viewport, dx: number, dy: number, box: Box): Viewport {
  'worklet';
  return clampViewport({ scale: start.scale, tx: start.tx + dx, ty: start.ty + dy }, box);
}

/** A screen point as fractions of the outline (0 to 1 each way), or null when it is off the outline. */
export function toFraction(v: Viewport, box: Box, sx: number, sy: number): { x: number; y: number } | null {
  'worklet';
  if (box.width <= 0 || box.height <= 0) return null;
  const x = (sx - v.tx) / v.scale / box.width;
  const y = (sy - v.ty) / v.scale / box.height;
  if (x < 0 || x > 1 || y < 0 || y > 1) return null;
  return { x, y };
}

export function toScreen(v: Viewport, box: Box, fx: number, fy: number): { x: number; y: number } {
  'worklet';
  return { x: v.tx + v.scale * fx * box.width, y: v.ty + v.scale * fy * box.height };
}

/** The mark under a screen point: the nearest within the touch radius, or -1. */
export function hitMark(v: Viewport, box: Box, marks: readonly { x: number; y: number }[], sx: number, sy: number): number {
  'worklet';
  let best = -1;
  let bestD = MARK_HIT_RADIUS * MARK_HIT_RADIUS;
  for (let i = 0; i < marks.length; i += 1) {
    const p = toScreen(v, box, marks[i]!.x, marks[i]!.y);
    const d = (p.x - sx) * (p.x - sx) + (p.y - sy) * (p.y - sy);
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** Moves a dragged mark by a screen distance, staying on the outline. */
export function dragTo(v: Viewport, box: Box, start: { x: number; y: number }, dx: number, dy: number): { x: number; y: number } {
  'worklet';
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  return { x: clamp(start.x + dx / v.scale / box.width), y: clamp(start.y + dy / v.scale / box.height) };
}

/** The largest box of the outline's aspect ratio that fits the space given. */
export function fitBox(aspect: { width: number; height: number }, space: { width: number; height: number }): Box {
  const ratio = aspect.width / aspect.height;
  let width = space.width;
  let height = width / ratio;
  if (height > space.height) {
    height = space.height;
    width = height * ratio;
  }
  // Not rounded, so the outline keeps its exact shape and marks land where they were placed.
  return { width: Math.max(0, width), height: Math.max(0, height) };
}
