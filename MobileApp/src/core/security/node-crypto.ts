import { webcrypto, randomBytes, createHash, scrypt } from 'node:crypto';
import type { CryptoProvider } from './crypto';

/** CryptoProvider for tests and the stand-in CCWIS (Node). The device uses src/platform/crypto.ts. */
export const nodeCrypto: CryptoProvider = {
  randomBytes: (n) => new Uint8Array(randomBytes(n)),
  async encrypt(key, plaintext) {
    const iv = new Uint8Array(randomBytes(12));
    const k = await webcrypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
    const ct = new Uint8Array(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, plaintext));
    const out = new Uint8Array(12 + ct.length);
    out.set(iv);
    out.set(ct, 12);
    return out;
  },
  async decrypt(key, combined) {
    const k = await webcrypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt']);
    return new Uint8Array(await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: combined.slice(0, 12) }, k, combined.slice(12)));
  },
  async sha256Hex(bytes) {
    return createHash('sha256').update(bytes).digest('hex');
  },
  deriveKey(secret, salt, p) {
    return new Promise((resolve, reject) =>
      scrypt(secret, salt, 32, { N: p.N, r: p.r, p: p.p, maxmem: 64 * 1024 * 1024 }, (err, key) =>
        err ? reject(err) : resolve(new Uint8Array(key)),
      ),
    );
  },
};
