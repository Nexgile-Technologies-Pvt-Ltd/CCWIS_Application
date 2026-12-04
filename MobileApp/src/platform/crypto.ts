import * as ExpoCrypto from 'expo-crypto';
import { scrypt } from '@noble/hashes/scrypt.js';
import { toHex } from '@/core/util/ids';
import { utf8, type CryptoProvider } from '@/core/security/crypto';

/**
 * Device cryptography: random bytes, SHA-256 and AES-256-GCM from expo-crypto (native), and scrypt
 * for the PIN key from @noble/hashes (audited, pure JS).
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
  /**
   * scrypt in one run. Unlocking waits for it either way, and yielding inside it (scryptAsync) made
   * it several times slower: noble yields with setTimeout(0), and React Native fires timers only on
   * the next display frame (JavaTimerManager's frame callback; RCTTiming createTimerForNextFrame).
   * One frame first lets the lock screen draw its spinner, a native view that keeps turning while
   * JavaScript works; the keypad is disabled meanwhile. The key and PIN_KDF's cost are unchanged.
   */
  async deriveKey(secret, salt, p) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    return scrypt(utf8.encode(secret), salt, { N: p.N, r: p.r, p: p.p, dkLen: 32 });
  },
};
