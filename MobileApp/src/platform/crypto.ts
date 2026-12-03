import * as ExpoCrypto from 'expo-crypto';
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { toHex } from '@/core/util/ids';
import { utf8, type CryptoProvider } from '@/core/security/crypto';

/**
 * Device cryptography: random bytes, SHA-256 and AES-256-GCM from expo-crypto (native), and scrypt
 * for the PIN key from @noble/hashes (audited, pure JS; async so the UI keeps responding).
 * Sealed format: IV (12) | ciphertext | tag (16), the same as the Node provider used in tests.
 */
export const deviceCrypto: CryptoProvider = {
  randomBytes: (n) => ExpoCrypto.getRandomBytes(n),
  async encrypt(key, plaintext) {
    const k = await ExpoCrypto.AESEncryptionKey.import(key);
    const sealed = await ExpoCrypto.aesEncryptAsync(plaintext, k);
    return (await sealed.combined('bytes')) as Uint8Array;
  },
  async decrypt(key, combined) {
    const k = await ExpoCrypto.AESEncryptionKey.import(key);
    const sealed = ExpoCrypto.AESSealedData.fromCombined(combined, { ivLength: 12, tagLength: 16 });
    return (await ExpoCrypto.aesDecryptAsync(sealed, k, { output: 'bytes' })) as Uint8Array;
  },
  async sha256Hex(bytes) {
    const d = await ExpoCrypto.digest(ExpoCrypto.CryptoDigestAlgorithm.SHA256, bytes as Uint8Array<ArrayBuffer>);
    return toHex(new Uint8Array(d));
  },
  deriveKey: (secret, salt, p) => scryptAsync(utf8.encode(secret), salt, { N: p.N, r: p.r, p: p.p, dkLen: 32, asyncTick: 10 }),
};
