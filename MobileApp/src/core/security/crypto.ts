/**
 * Cryptography the core needs, provided by the platform: expo-crypto on the device
 * (src/platform/crypto.ts), Node's WebCrypto in tests. AES-256-GCM, SHA-256, secure random bytes and
 * a slow key-derivation function for the app PIN (Spec, tech §4.4; MOB-SEC-01).
 */
export interface CryptoProvider {
  randomBytes(n: number): Uint8Array;
  /** AES-GCM; returns iv (12) | ciphertext | tag (16). */
  encrypt(key: Uint8Array, plaintext: Uint8Array): Promise<Uint8Array>;
  decrypt(key: Uint8Array, combined: Uint8Array): Promise<Uint8Array>;
  /** Lower-case hex SHA-256. */
  sha256Hex(bytes: Uint8Array): Promise<string>;
  /** Slow KDF for the PIN (scrypt), 32 bytes. */
  deriveKey(secret: string, salt: Uint8Array, params: KdfParams): Promise<Uint8Array>;
}

export interface KdfParams {
  readonly N: number;
  readonly r: number;
  readonly p: number;
}

/** scrypt cost for the PIN. Interactive-login strength; tune on the lowest reference device (D7, §13). */
export const PIN_KDF: KdfParams = { N: 2 ** 14, r: 8, p: 1 };

export const utf8 = {
  encode: (s: string) => new TextEncoder().encode(s),
  decode: (b: Uint8Array) => new TextDecoder().decode(b),
};

export function toBase64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += chars[a >> 2];
    out += chars[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? '=' : chars[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? '=' : chars[c & 63];
  }
  return out;
}

export function fromBase64(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const lookup = new Map([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].map((c, i) => [c, i]));
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = [0, 1, 2, 3].map((k) => lookup.get(clean[i + k] ?? 'A') ?? 0);
    const triple = (n[0]! << 18) | (n[1]! << 12) | (n[2]! << 6) | n[3]!;
    if (o < out.length) out[o++] = (triple >> 16) & 255;
    if (o < out.length) out[o++] = (triple >> 8) & 255;
    if (o < out.length) out[o++] = triple & 255;
  }
  return out;
}
