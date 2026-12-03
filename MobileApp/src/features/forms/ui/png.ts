/**
 * A drawn signature as a PNG data URL, the form CCWIS stores (esign.service.ts: `data:image/png;base64,`
 * and at most 200,000 characters; engine-forms `signature` fields hold the same). Pure TypeScript, so it
 * runs the same on Android, iOS and in tests: the strokes are drawn into a 1-bit black-and-white bitmap
 * and written as an uncompressed PNG (about 20,000 characters at the default size).
 */
export interface Point {
  readonly x: number;
  readonly y: number;
}
export type Stroke = readonly Point[];

export const PNG_SIZE = { width: 600, height: 200 } as const;

/** Draws the strokes (in pad coordinates) scaled to fit the output, with a round pen. */
export function rasterise(
  strokes: readonly Stroke[],
  pad: { width: number; height: number },
  out: { width: number; height: number } = PNG_SIZE,
  penWidth = 4,
): Uint8Array {
  const { width, height } = out;
  const rowBytes = Math.ceil(width / 8);
  // 1 = white, 0 = black (PNG greyscale at bit depth 1).
  const bits = new Uint8Array(rowBytes * height).fill(0xff);
  const scale = Math.min(width / Math.max(pad.width, 1), height / Math.max(pad.height, 1));
  const dx = (width - pad.width * scale) / 2;
  const dy = (height - pad.height * scale) / 2;
  const r = penWidth / 2;
  const r2 = r * r;
  const dot = (cx: number, cy: number) => {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      if (y < 0 || y >= height) continue;
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        if (x < 0 || x >= width) continue;
        const ddx = x - cx;
        const ddy = y - cy;
        if (ddx * ddx + ddy * ddy > r2) continue;
        const i = y * rowBytes + (x >> 3);
        bits[i] = bits[i]! & ~(0x80 >> (x & 7));
      }
    }
  };
  for (const stroke of strokes) {
    const pts = stroke.map((p) => ({ x: dx + p.x * scale, y: dy + p.y * scale }));
    if (pts.length === 1) dot(pts[0]!.x, pts[0]!.y);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2));
      for (let s = 0; s <= steps; s++) dot(a.x + ((b.x - a.x) * s) / steps, a.y + ((b.y - a.y) * s) / steps);
    }
  }
  return bits;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (const x of bytes) {
    a = (a + x) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];

function chunk(type: string, data: Uint8Array): number[] {
  const typed = new Uint8Array(4 + data.length);
  for (let i = 0; i < 4; i++) typed[i] = type.charCodeAt(i);
  typed.set(data, 4);
  return [...u32(data.length), ...typed, ...u32(crc32(typed))];
}

/** zlib with stored (uncompressed) deflate blocks: valid for every PNG reader. */
function zlibStored(raw: Uint8Array): Uint8Array {
  const out: number[] = [0x78, 0x01];
  for (let i = 0; i < raw.length || i === 0; i += 65535) {
    const block = raw.subarray(i, Math.min(i + 65535, raw.length));
    const last = i + 65535 >= raw.length;
    out.push(last ? 1 : 0, block.length & 0xff, block.length >> 8, ~block.length & 0xff, (~block.length >> 8) & 0xff);
    for (const b of block) out.push(b);
    if (last) break;
  }
  out.push(...u32(adler32(raw)));
  return Uint8Array.from(out);
}

/** A 1-bit greyscale PNG of the bitmap. */
export function encodePng(bits: Uint8Array, width: number, height: number): Uint8Array {
  const rowBytes = Math.ceil(width / 8);
  const raw = new Uint8Array((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (rowBytes + 1)] = 0; // filter: none
    raw.set(bits.subarray(y * rowBytes, (y + 1) * rowBytes), y * (rowBytes + 1) + 1);
  }
  const ihdr = Uint8Array.from([...u32(width), ...u32(height), 1, 0, 0, 0, 0]);
  return Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk('IHDR', ihdr),
    ...chunk('IDAT', zlibStored(raw)),
    ...chunk('IEND', new Uint8Array(0)),
  ]);
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function base64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? '=' : B64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? '=' : B64[c & 63];
  }
  return out;
}

/** The strokes as `data:image/png;base64,...`, or null when nothing was drawn. */
export function signaturePng(strokes: readonly Stroke[], pad: { width: number; height: number }): string | null {
  if (!strokes.some((s) => s.length > 0)) return null;
  const bits = rasterise(strokes, pad);
  return `data:image/png;base64,${base64(encodePng(bits, PNG_SIZE.width, PNG_SIZE.height))}`;
}
