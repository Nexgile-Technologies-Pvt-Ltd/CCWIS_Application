import { ellipse, ellipsePath, mirror, pointInPolygon, smoothClosedPath, polygonPath, type Pt } from './geometry';
import type { BodyView, OutlineRef } from './model';

/**
 * The outline catalogue (tech §11.1; MOB-BODY-01..03). Outlines ship with the app as drawing data,
 * so the screen (react-native-svg) and the PDF (HTML for expo-print) draw the same shapes. Each has
 * an id and a version; a marker keeps both, so a redrawn outline is a new version and old markers
 * still draw on the version they were placed on. Never edit or remove a published version.
 *
 * The figures are sex-neutral and schematic. The genital area is a labelled, dashed region with no
 * anatomical drawing (MOB-BODY-02).
 *
 * Each outline carries a region map: polygons tagged with an `injury-area` code (tech §11.1). The
 * codes are CCWIS's placeholder keys until open question Q-153-2 closes
 * (SourceCode/packages/model/src/defaults/cps-findings-cjams.ts:114–127, keys from codeKey()).
 */

export interface OutlineRegion {
  /** An `injury-area` code key. */
  readonly region: string;
  /** Outline units. */
  readonly polygon: readonly Pt[];
}

export interface OutlineShape {
  readonly d: string;
  /** body: the figure's outline; guide: light orientation lines; zone: a dashed, labelled region. */
  readonly kind: 'body' | 'guide' | 'zone';
}

export interface OutlineLabel {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

export interface Outline extends OutlineRef {
  readonly band: string;
  readonly view: BodyView;
  /** viewBox width and height, outline units. */
  readonly width: number;
  readonly height: number;
  readonly shapes: readonly OutlineShape[];
  /** In hit-test order: the most specific region first. */
  readonly regions: readonly OutlineRegion[];
  readonly labels: readonly OutlineLabel[];
}

/**
 * Age bands (MOB-BODY-02). The bands are Decision D12 (Children's Division). Until it is made the
 * catalogue has one band for every child; D12's bands become new outlines with new ids, and markers
 * already recorded keep drawing on the outline they were placed on.
 */
export interface AgeBand {
  readonly key: string;
  readonly label: string;
  /** Inclusive lower and exclusive upper age in years; null when open. */
  readonly fromYears: number | null;
  readonly toYears: number | null;
}

export const AGE_BANDS: readonly AgeBand[] = [{ key: 'all', label: 'Child', fromYears: null, toYears: null }];

/** The band whose outlines a child gets. A child with no birth date gets the first band. */
export function ageBandFor(birthDate: string | null, now: number): AgeBand {
  const age = birthDate ? ageInYears(birthDate, now) : null;
  const hit = AGE_BANDS.find((b) => age !== null && (b.fromYears === null || age >= b.fromYears) && (b.toYears === null || age < b.toYears));
  return hit ?? AGE_BANDS[0]!;
}

export function ageInYears(birthDate: string, now: number): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthDate);
  if (!m) return null;
  const today = new Date(now);
  let age = today.getUTCFullYear() - Number(m[1]);
  const beforeBirthday = today.getUTCMonth() + 1 < Number(m[2]) || (today.getUTCMonth() + 1 === Number(m[2]) && today.getUTCDate() < Number(m[3]));
  if (beforeBirthday) age -= 1;
  return age;
}

// ----- drawing data ---------------------------------------------------------------------------------

const W = 200;
const H = 400;

/** Front and back silhouette, viewer's left half, from the neck round the arm and leg to the crotch. */
const HALF: readonly Pt[] = [
  [91, 60], [91, 78], [74, 82], [62, 88], [57, 100], [52, 140], [46, 192], [42, 206], [41, 222], [45, 234], [51, 234],
  [55, 222], [57, 204], [58, 192], [62, 150], [67, 120], [68, 168], [64, 210], [66, 280], [70, 352], [66, 366], [62, 380],
  [68, 386], [94, 386], [95, 358], [96, 282], [98, 238], [100, 236],
];
const SILHOUETTE: readonly Pt[] = [...HALF, ...mirror(HALF.slice(0, -1), W).reverse()];

const ARM_L: readonly Pt[] = [[74, 82], [62, 88], [57, 100], [52, 140], [46, 192], [58, 192], [62, 150], [67, 120]];
const HAND_L: readonly Pt[] = [[46, 192], [42, 206], [41, 222], [45, 234], [51, 234], [55, 222], [57, 204], [58, 192]];
const LEG_L: readonly Pt[] = [[64, 210], [66, 280], [70, 352], [95, 358], [96, 282], [98, 238], [100, 236], [100, 210]];
const FOOT_L: readonly Pt[] = [[70, 352], [66, 366], [62, 380], [68, 386], [94, 386], [95, 358]];
const NECK: readonly Pt[] = [[90, 58], [110, 58], [110, 81], [90, 81]];
const GENITAL: readonly Pt[] = [[82, 206], [118, 206], [112, 234], [100, 240], [88, 234]];

const limbs = (): OutlineRegion[] => [
  { region: 'hands', polygon: HAND_L },
  { region: 'hands', polygon: mirror(HAND_L, W) },
  { region: 'feet', polygon: FOOT_L },
  { region: 'feet', polygon: mirror(FOOT_L, W) },
];

const bodyShapes = (): OutlineShape[] => [
  { d: smoothClosedPath(SILHOUETTE, 0.35), kind: 'body' },
  { d: ellipsePath(100, 36, 22, 28), kind: 'body' },
];

/** Which side of the child is which: on a front view the child's right is the viewer's left. */
const sides = (leftText: string, rightText: string): OutlineLabel[] => [
  { text: leftText, x: 16, y: 150, size: 12 },
  { text: rightText, x: 184, y: 150, size: 12 },
];

const FRONT: Outline = {
  id: 'child-all-front',
  version: 1,
  band: 'all',
  view: 'front',
  width: W,
  height: H,
  shapes: [...bodyShapes(), { d: polygonPath(GENITAL), kind: 'zone' }],
  regions: [
    { region: 'genital-area', polygon: GENITAL },
    ...limbs(),
    { region: 'face', polygon: ellipse(100, 40, 17, 21) },
    { region: 'neck', polygon: NECK },
    { region: 'arms', polygon: ARM_L },
    { region: 'arms', polygon: mirror(ARM_L, W) },
    { region: 'chest', polygon: [[74, 82], [126, 82], [133, 120], [132, 150], [68, 150], [67, 120]] },
    { region: 'abdomen', polygon: [[68, 150], [132, 150], [132, 168], [136, 210], [64, 210], [68, 168]] },
    { region: 'legs', polygon: LEG_L },
    { region: 'legs', polygon: mirror(LEG_L, W) },
    { region: 'head', polygon: ellipse(100, 36, 22, 28) },
  ],
  labels: [...sides('R', 'L'), { text: 'Genital', x: 100, y: 219, size: 6 }, { text: 'area', x: 100, y: 227, size: 6 }],
};

const BACK: Outline = {
  id: 'child-all-back',
  version: 1,
  band: 'all',
  view: 'back',
  width: W,
  height: H,
  shapes: bodyShapes(),
  regions: [
    ...limbs(),
    { region: 'neck', polygon: NECK },
    { region: 'arms', polygon: ARM_L },
    { region: 'arms', polygon: mirror(ARM_L, W) },
    { region: 'buttocks', polygon: [[66, 198], [134, 198], [136, 212], [134, 240], [100, 246], [66, 240], [64, 212]] },
    { region: 'back', polygon: [[74, 82], [126, 82], [133, 120], [132, 168], [134, 198], [66, 198], [68, 168], [67, 120]] },
    { region: 'legs', polygon: LEG_L },
    { region: 'legs', polygon: mirror(LEG_L, W) },
    { region: 'head', polygon: ellipse(100, 36, 22, 28) },
  ],
  labels: sides('L', 'R'),
};

/** Left side: the child faces the viewer's left. */
const SIDE_BODY: readonly Pt[] = [
  [93, 60], [92, 80], [80, 90], [74, 112], [76, 140], [78, 168], [76, 200], [82, 218], [84, 280], [90, 350], [72, 370],
  [66, 380], [70, 386], [110, 386], [112, 372], [108, 352], [114, 282], [120, 240], [130, 212], [124, 186], [124, 140],
  [126, 96], [114, 82], [110, 60],
];
const SIDE_ARM: readonly Pt[] = [[100, 82], [112, 86], [114, 100], [112, 150], [108, 192], [94, 192], [92, 150], [94, 100], [96, 86]];
const SIDE_HAND: readonly Pt[] = [[94, 192], [108, 192], [108, 214], [104, 230], [96, 228], [92, 212]];

const LEFT: Outline = {
  id: 'child-all-left',
  version: 1,
  band: 'all',
  view: 'left',
  width: W,
  height: H,
  shapes: [
    { d: smoothClosedPath(SIDE_BODY, 0.35), kind: 'body' },
    { d: ellipsePath(102, 36, 22, 27), kind: 'body' },
    { d: smoothClosedPath(armWithHand(), 0.3), kind: 'body' },
  ],
  regions: [
    { region: 'hands', polygon: SIDE_HAND },
    { region: 'feet', polygon: [[90, 350], [108, 352], [112, 372], [110, 386], [70, 386], [66, 380], [72, 370]] },
    { region: 'face', polygon: ellipse(91, 40, 12, 19) },
    { region: 'neck', polygon: [[92, 58], [110, 58], [114, 82], [92, 82]] },
    { region: 'arms', polygon: SIDE_ARM },
    { region: 'buttocks', polygon: [[100, 190], [124, 190], [130, 212], [120, 240], [100, 240]] },
    { region: 'chest', polygon: [[92, 82], [100, 82], [100, 150], [76, 150], [74, 112], [80, 90]] },
    { region: 'abdomen', polygon: [[76, 150], [100, 150], [100, 212], [82, 218], [76, 200], [78, 168]] },
    { region: 'back', polygon: [[100, 82], [114, 82], [126, 96], [124, 140], [124, 190], [100, 190]] },
    { region: 'legs', polygon: [[82, 218], [100, 212], [100, 240], [120, 240], [114, 282], [108, 352], [90, 350], [84, 280]] },
    { region: 'head', polygon: ellipse(102, 36, 22, 27) },
  ],
  labels: [{ text: 'Front', x: 40, y: 150, size: 10 }],
};

/** The arm and hand of the side view as one closed outline drawn over the torso. */
function armWithHand(): Pt[] {
  return [[100, 82], [112, 86], [114, 100], [112, 150], [108, 192], [108, 214], [104, 230], [96, 228], [92, 212], [94, 192], [92, 150], [94, 100], [96, 86]];
}

function mirrorOutline(o: Outline, id: string, view: BodyView): Outline {
  return {
    ...o,
    id,
    view,
    shapes: [
      { d: smoothClosedPath(mirror(SIDE_BODY, W), 0.35), kind: 'body' },
      { d: ellipsePath(W - 102, 36, 22, 27), kind: 'body' },
      { d: smoothClosedPath(mirror(armWithHand(), W), 0.3), kind: 'body' },
    ],
    regions: o.regions.map((r) => ({ region: r.region, polygon: mirror(r.polygon, W) })),
    labels: o.labels.map((l) => ({ ...l, x: W - l.x })),
  };
}

const RIGHT = mirrorOutline(LEFT, 'child-all-right', 'right');

const HW = 200;
const HH = 240;
const HEAD_DETAIL: Outline = {
  id: 'child-all-head',
  version: 1,
  band: 'all',
  view: 'head',
  width: HW,
  height: HH,
  shapes: [
    { d: polygonPath([[74, 170], [70, 236], [130, 236], [126, 170]]), kind: 'body' },
    { d: ellipsePath(42, 112, 9, 18), kind: 'body' },
    { d: ellipsePath(158, 112, 9, 18), kind: 'body' },
    { d: ellipsePath(100, 108, 58, 76), kind: 'body' },
    // Light guides for placing marks near the eyes, nose and mouth.
    { d: ellipsePath(80, 108, 9, 4), kind: 'guide' },
    { d: ellipsePath(120, 108, 9, 4), kind: 'guide' },
    { d: 'M100 116 L94 142 L104 144', kind: 'guide' },
    { d: 'M86 160 Q100 166 114 160', kind: 'guide' },
  ],
  regions: [
    { region: 'face', polygon: ellipse(100, 120, 46, 58) },
    { region: 'neck', polygon: [[74, 172], [126, 172], [130, 236], [70, 236]] },
    { region: 'head', polygon: ellipse(42, 112, 9, 18) },
    { region: 'head', polygon: ellipse(158, 112, 9, 18) },
    { region: 'head', polygon: ellipse(100, 108, 58, 76) },
  ],
  labels: sides('R', 'L').map((l) => ({ ...l, y: 60 })),
};

/** Every outline version ever published. Add new versions; never edit or remove one. */
export const OUTLINES: readonly Outline[] = [FRONT, BACK, LEFT, RIGHT, HEAD_DETAIL];

export function getOutline(ref: OutlineRef): Outline | null {
  return OUTLINES.find((o) => o.id === ref.id && o.version === ref.version) ?? null;
}

/** The newest outline of a band and view, for new markers. */
export function currentOutline(band: string, view: BodyView): Outline {
  const found = OUTLINES.filter((o) => o.band === band && o.view === view).sort((a, b) => b.version - a.version)[0];
  if (found) return found;
  const fallback = OUTLINES.filter((o) => o.band === AGE_BANDS[0]!.key && o.view === view).sort((a, b) => b.version - a.version)[0];
  if (!fallback) throw new Error(`No outline for view ${view}`);
  return fallback;
}

/** Views a band offers, front first (functional specification §5.1: "front view first"). */
export function viewsFor(band: string): BodyView[] {
  const order: BodyView[] = ['front', 'back', 'left', 'right', 'head'];
  return order.filter((v) => OUTLINES.some((o) => o.view === v && (o.band === band || o.band === AGE_BANDS[0]!.key)));
}

/** A tap at fractions (fx, fy) proposes the region it falls in (tech §11.1), or null outside the figure. */
export function regionAt(outline: Outline, fx: number, fy: number): string | null {
  const p: Pt = [fx * outline.width, fy * outline.height];
  return outline.regions.find((r) => pointInPolygon(p, r.polygon))?.region ?? null;
}

/** Region codes an outline maps, each once, in hit-test order. */
export function regionsOf(outline: Outline): string[] {
  return [...new Set(outline.regions.map((r) => r.region))];
}

/**
 * Where a marker goes when the worker picks a region from the list instead of tapping (MOB-BODY-11,
 * "without precise touch"): the point of the region deepest inside it, away from its edges and from
 * any more specific region drawn over it, as fractions. Worked out once per outline and region.
 */
export function anchorOf(outline: Outline, region: string): { x: number; y: number } | null {
  const key = `${outline.id}@${outline.version}:${region}`;
  if (anchors.has(key)) return anchors.get(key) ?? null;
  const polys = outline.regions.filter((r) => r.region === region).map((r) => r.polygon);
  if (!polys.length) return null;
  // The largest polygon of the region (a pair of arms anchors on one arm).
  const poly = polys.sort((a, b) => area(b) - area(a))[0]!;
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.floor(Math.min(...xs)) - 1, Math.ceil(Math.max(...xs)) + 1, Math.floor(Math.min(...ys)) - 1, Math.ceil(Math.max(...ys)) + 1];
  const inside: Pt[] = [];
  const outside: Pt[] = [];
  for (let y = y0; y <= y1; y += 1)
    for (let x = x0; x <= x1; x += 1) {
      const fx = x / outline.width;
      const fy = y / outline.height;
      (pointInPolygon([x, y], poly) && regionAt(outline, fx, fy) === region ? inside : outside).push([x, y]);
    }
  let best: Pt | null = null;
  let bestDepth = -1;
  for (const p of inside) {
    let depth = Infinity;
    for (const q of outside) {
      const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
      if (d < depth) depth = d;
      if (depth <= bestDepth) break;
    }
    if (depth > bestDepth) {
      bestDepth = depth;
      best = p;
    }
  }
  const out = best ? { x: best[0] / outline.width, y: best[1] / outline.height } : null;
  anchors.set(key, out);
  return out;
}

const anchors = new Map<string, { x: number; y: number } | null>();

function area(poly: readonly Pt[]): number {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j]![0] * poly[i]![1] - poly[i]![0] * poly[j]![1];
  return Math.abs(a / 2);
}

