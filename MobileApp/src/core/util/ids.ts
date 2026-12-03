/**
 * UUIDv7 made on the device (Spec, tech §3.1 "Idempotent by construction"; API contract §2). CCWIS
 * makes its own ids as UUIDv7 in application code (SourceCode/db/src/ids.ts), so it can accept them.
 */
export type RandomBytes = (n: number) => Uint8Array;

let lastMs = -1;
let counter = 0;

export function uuidv7(random: RandomBytes, nowMs: number = Date.now()): string {
  const bytes = random(16);
  // Keep ids made in the same millisecond in order: a 12-bit counter in rand_a.
  if (nowMs === lastMs) counter = (counter + 1) & 0xfff;
  else {
    lastMs = nowMs;
    counter = ((bytes[6] ?? 0) & 0x0f) * 16 + ((bytes[7] ?? 0) >> 4);
    counter &= 0x7ff;
  }
  let ms = nowMs;
  for (let i = 5; i >= 0; i--) {
    bytes[i] = ms % 256;
    ms = Math.floor(ms / 256);
  }
  bytes[6] = 0x70 | ((counter >> 8) & 0x0f);
  bytes[7] = counter & 0xff;
  bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A correlation id for one HTTP request; CCWIS keeps ids matching ^[A-Za-z0-9-]{8,64}$. */
export const CORRELATION_RE = /^[A-Za-z0-9-]{8,64}$/;

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
