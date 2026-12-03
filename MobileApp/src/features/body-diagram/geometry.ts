/** Plane geometry for outlines and markers. Coordinates are outline units unless named fractions. */
export type Pt = readonly [number, number];

/** Even-odd ray casting; a point on an edge may fall either side, which is fine for a tap. */
export function pointInPolygon(p: Pt, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A polygon approximating an ellipse, `n` points. */
export function ellipse(cx: number, cy: number, rx: number, ry: number, n = 24): Pt[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * i) / n;
    return [round(cx + rx * Math.cos(a)), round(cy + ry * Math.sin(a))] as const;
  });
}

/** Mirror across the vertical centre line of an outline `width` wide. */
export function mirror(poly: readonly Pt[], width: number): Pt[] {
  return poly.map(([x, y]) => [width - x, y] as const);
}

/** Area-weighted centroid; falls back to the vertex mean for a degenerate polygon. */
export function centroid(poly: readonly Pt[]): Pt {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    const f = xj * yi - xi * yj;
    a += f;
    cx += (xj + xi) * f;
    cy += (yj + yi) * f;
  }
  if (Math.abs(a) < 1e-9) {
    const n = poly.length || 1;
    return [poly.reduce((s, q) => s + q[0], 0) / n, poly.reduce((s, q) => s + q[1], 0) / n];
  }
  a *= 3;
  return [cx / a, cy / a];
}

/** Closed polygon as an SVG path with straight edges. */
export function polygonPath(poly: readonly Pt[]): string {
  return `M${poly.map(([x, y]) => `${fmt(x)} ${fmt(y)}`).join(' L')} Z`;
}

/**
 * Closed smooth SVG path through every point (Catmull-Rom as cubic Béziers), for outlines that read
 * as a body rather than a polygon. Hit-testing uses the straight polygon through the same points.
 */
export function smoothClosedPath(points: readonly Pt[], tension = 0.5): string {
  const n = points.length;
  if (n < 3) return polygonPath(points);
  const p = (i: number) => points[((i % n) + n) % n]!;
  let d = `M${fmt(p(0)[0])} ${fmt(p(0)[1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = p(i - 1);
    const p1 = p(i);
    const p2 = p(i + 1);
    const p3 = p(i + 2);
    const k = tension / 3;
    const c1: Pt = [p1[0] + (p2[0] - p0[0]) * k, p1[1] + (p2[1] - p0[1]) * k];
    const c2: Pt = [p2[0] - (p3[0] - p1[0]) * k, p2[1] - (p3[1] - p1[1]) * k];
    d += ` C${fmt(c1[0])} ${fmt(c1[1])} ${fmt(c2[0])} ${fmt(c2[1])} ${fmt(p2[0])} ${fmt(p2[1])}`;
  }
  return `${d} Z`;
}

export function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  return `M${fmt(cx - rx)} ${fmt(cy)} A${fmt(rx)} ${fmt(ry)} 0 1 0 ${fmt(cx + rx)} ${fmt(cy)} A${fmt(rx)} ${fmt(ry)} 0 1 0 ${fmt(cx - rx)} ${fmt(cy)} Z`;
}

export function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, v));
}

/** Fractions are stored to 4 decimals: under a tenth of a millimetre on a phone or a printed page. */
export function roundFraction(v: number): number {
  return Math.round(clamp01(v) * 10_000) / 10_000;
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}

function fmt(v: number): string {
  return String(Math.round(v * 100) / 100);
}
