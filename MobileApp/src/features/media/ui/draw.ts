import { MARK_COLOURS, strokeToPath, type Shape } from '../annotations';

/**
 * Geometry for photo marks (MOB-ATT-07). Shapes are stored in fractions of the photo (annotations.ts):
 * x and rx of its width, y and ry of its height, and the line width of its width. These helpers turn
 * them into SVG path data at any display size, and turn the worker's drags into shapes.
 */
export interface Box {
  width: number;
  height: number;
}
export interface Pt {
  x: number;
  y: number;
}

export type Tool = 'pen' | 'arrow' | 'ellipse';
export type Colour = (typeof MARK_COLOURS)[number];

/** Line widths offered, as fractions of the photo's width. */
export const LINE_WIDTHS = { thin: 0.004, medium: 0.008, thick: 0.016 } as const;

const r = (n: number) => Math.round(n * 10) / 10;

export function shapeToSvg(s: Shape, box: Box): { d: string; strokeWidth: number; colour: string } {
  const X = (x: number) => r(x * box.width);
  const Y = (y: number) => r(y * box.height);
  const strokeWidth = Math.max(1, s.width * box.width);
  switch (s.kind) {
    case 'path':
      return { d: s.points.map(([x, y], i) => `${i ? 'L' : 'M'}${X(x)} ${Y(y)}`).join(' '), strokeWidth, colour: s.colour };
    case 'arrow': {
      const [fx, fy] = [X(s.from[0]), Y(s.from[1])];
      const [tx, ty] = [X(s.to[0]), Y(s.to[1])];
      const angle = Math.atan2(ty - fy, tx - fx);
      const head = Math.max(strokeWidth * 4, Math.min(box.width, box.height) * 0.03);
      const spread = Math.PI / 7;
      const h1 = { x: r(tx - head * Math.cos(angle - spread)), y: r(ty - head * Math.sin(angle - spread)) };
      const h2 = { x: r(tx - head * Math.cos(angle + spread)), y: r(ty - head * Math.sin(angle + spread)) };
      return { d: `M${fx} ${fy} L${tx} ${ty} M${h1.x} ${h1.y} L${tx} ${ty} L${h2.x} ${h2.y}`, strokeWidth, colour: s.colour };
    }
    case 'ellipse': {
      const cx = X(s.center[0]);
      const cy = Y(s.center[1]);
      const rx = r(s.rx * box.width);
      const ry = r(s.ry * box.height);
      return {
        d: `M${r(cx - rx)} ${cy} A${rx} ${ry} 0 1 0 ${r(cx + rx)} ${cy} A${rx} ${ry} 0 1 0 ${r(cx - rx)} ${cy} Z`,
        strokeWidth,
        colour: s.colour,
      };
    }
  }
}

const clamp = (n: number) => Math.min(1, Math.max(0, Math.round(n * 10000) / 10000));
const frac = (p: Pt, box: Box): [number, number] => [clamp(p.x / box.width), clamp(p.y / box.height)];

/** The smallest drag that makes an arrow or ellipse, in fractions of the photo. */
const MIN_DRAG = 0.02;

/** A finished drag as a shape, or null when it is too small to mean anything (a tap). */
export function dragToShape(tool: Tool, points: readonly Pt[], box: Box, style: { colour: Colour; width: number }): Shape | null {
  if (box.width <= 0 || box.height <= 0 || points.length < 2) return null;
  if (tool === 'pen') return strokeToPath(points, box, style);
  const start = frac(points[0]!, box);
  const end = frac(points[points.length - 1]!, box);
  if (Math.hypot(end[0] - start[0], end[1] - start[1]) < MIN_DRAG) return null;
  if (tool === 'arrow') return { kind: 'arrow', from: start, to: end, ...style };
  const rx = clamp(Math.abs(end[0] - start[0]) / 2);
  const ry = clamp(Math.abs(end[1] - start[1]) / 2);
  if (rx < MIN_DRAG / 2 || ry < MIN_DRAG / 2) return null;
  return { kind: 'ellipse', center: [clamp((start[0] + end[0]) / 2), clamp((start[1] + end[1]) / 2)], rx, ry, ...style };
}

/** The display size of a photo fitted inside a frame, keeping its aspect ratio. */
export function fitBox(photo: { width: number | null; height: number | null }, frame: Box): Box {
  const w = photo.width && photo.width > 0 ? photo.width : 4;
  const h = photo.height && photo.height > 0 ? photo.height : 3;
  const scale = Math.min(frame.width / w, frame.height / h);
  return { width: Math.floor(w * scale), height: Math.floor(h * scale) };
}
