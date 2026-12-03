import { fromHex, toHex } from '../util/ids';
import { PIN_KDF, utf8, type CryptoProvider } from './crypto';

/**
 * The data key and its protection (Spec, tech §4.4 and §8.3; Project Documentation §10.2;
 * MOB-AUTH-02, MOB-SEC-01, MOB-SEC-03):
 * - one random 256-bit data key opens the database (SQLCipher) and wraps each vault file's key;
 * - a biometric-protected copy in Keychain / Keystore (released only after Face ID, Touch ID or a
 *   fingerprint; invalidated by the OS when biometrics change);
 * - a PIN-protected copy: the data key sealed with AES-GCM under scrypt(PIN), so unsynced work
 *   survives a biometric change;
 * - failed PIN attempts are counted; at the limit the device crypto-erases (D7);
 * - wipe destroys the wrapped keys first, so the data is unreadable even before files are deleted.
 */
export interface SecureKeyStore {
  get(key: string, opts?: { requireAuthentication?: boolean; prompt?: string }): Promise<string | null>;
  set(key: string, value: string, opts?: { requireAuthentication?: boolean }): Promise<void>;
  delete(key: string, opts?: { requireAuthentication?: boolean }): Promise<void>;
}

export const KEYS = {
  pinRecord: 'ccwis.pin-wrapped-data-key',
  biometricKey: 'ccwis.biometric-data-key',
  failedUnlocks: 'ccwis.failed-unlocks',
  refreshToken: 'ccwis.refresh-token',
  account: 'ccwis.account',
  deviceId: 'ccwis.device-id',
  /** When offline use stops without an online sign-in (MOB-AUTH-04). Not secret; read while locked. */
  offlineWindowEnd: 'ccwis.offline-window-end',
  /** Unsent item count at the last lock, so a shared device knows before unlock (MOB-AUTH-06). */
  unsentCount: 'ccwis.unsent-count',
  /** CCWIS revoked this device: the store stays closed until an online sign-in CCWIS accepts. Not secret. */
  deviceRevoked: 'ccwis.device-revoked',
} as const;

/** Placeholder until State security sets D7; shown to the worker with the unsent count. */
export const DEFAULT_MAX_FAILED_UNLOCKS = 10;
export const PIN_LENGTH = 6;

interface PinRecord {
  v: 1;
  salt: string;
  wrapped: string;
  kdf: typeof PIN_KDF;
}

export type UnlockResult =
  | { ok: true; dataKey: Uint8Array }
  | { ok: false; reason: 'wrong-pin'; attemptsLeft: number }
  | { ok: false; reason: 'erased' }
  | { ok: false; reason: 'no-key' }
  | { ok: false; reason: 'cancelled' | 'unavailable'; message: string };

export function validPin(pin: string): boolean {
  return new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin) && !/^(\d)\1+$/.test(pin) && !'0123456789'.includes(pin) && !'9876543210'.includes(pin);
}

export class KeyManager {
  constructor(
    private readonly store: SecureKeyStore,
    private readonly crypto: CryptoProvider,
    private readonly maxFailed: () => number = () => DEFAULT_MAX_FAILED_UNLOCKS,
  ) {}

  newDataKey(): Uint8Array {
    return this.crypto.randomBytes(32);
  }

  async hasKey(): Promise<boolean> {
    return (await this.store.get(KEYS.pinRecord)) !== null;
  }

  /** Protects the data key with the PIN, and with biometrics when the worker allows it. */
  async protect(dataKey: Uint8Array, pin: string, biometric: boolean): Promise<void> {
    if (!validPin(pin)) throw new Error('PIN_INVALID');
    const salt = this.crypto.randomBytes(16);
    const kek = await this.crypto.deriveKey(pin, salt, PIN_KDF);
    const wrapped = await this.crypto.encrypt(kek, dataKey);
    const record: PinRecord = { v: 1, salt: toHex(salt), wrapped: toHex(wrapped), kdf: PIN_KDF };
    await this.store.set(KEYS.pinRecord, JSON.stringify(record));
    await this.store.set(KEYS.failedUnlocks, '0');
    if (biometric) await this.enableBiometric(dataKey);
    else await this.disableBiometric();
  }

  async enableBiometric(dataKey: Uint8Array): Promise<void> {
    await this.store.set(KEYS.biometricKey, toHex(dataKey), { requireAuthentication: true });
    await this.setBiometricFlag(true);
  }

  async disableBiometric(): Promise<void> {
    await this.store.delete(KEYS.biometricKey, { requireAuthentication: true }).catch(() => undefined);
    await this.setBiometricFlag(false);
  }

  async biometricEnabled(): Promise<boolean> {
    // Reading would prompt; presence is recorded beside it.
    return (await this.store.get(`${KEYS.biometricKey}.on`)) === '1';
  }

  async setBiometricFlag(on: boolean): Promise<void> {
    await this.store.set(`${KEYS.biometricKey}.on`, on ? '1' : '0');
  }

  /** MOB-AUTH-02: unlock with the app PIN, offline. A wrong PIN counts toward the erase limit. */
  async unlockWithPin(pin: string): Promise<UnlockResult> {
    const raw = await this.store.get(KEYS.pinRecord);
    if (!raw) return { ok: false, reason: 'no-key' };
    const rec = JSON.parse(raw) as PinRecord;
    try {
      const kek = await this.crypto.deriveKey(pin, fromHex(rec.salt), rec.kdf);
      const dataKey = await this.crypto.decrypt(kek, fromHex(rec.wrapped));
      await this.store.set(KEYS.failedUnlocks, '0');
      return { ok: true, dataKey };
    } catch {
      const failed = Number((await this.store.get(KEYS.failedUnlocks)) ?? '0') + 1;
      await this.store.set(KEYS.failedUnlocks, String(failed));
      const left = this.maxFailed() - failed;
      if (left <= 0) {
        await this.eraseKeys();
        return { ok: false, reason: 'erased' };
      }
      return { ok: false, reason: 'wrong-pin', attemptsLeft: left };
    }
  }

  async attemptsLeft(): Promise<number> {
    const failed = Number((await this.store.get(KEYS.failedUnlocks)) ?? '0');
    return Math.max(0, this.maxFailed() - failed);
  }

  /** MOB-AUTH-02: unlock with the device biometric; the OS prompts. Never contacts the server. */
  async unlockWithBiometric(prompt: string): Promise<UnlockResult> {
    try {
      const hex = await this.store.get(KEYS.biometricKey, { requireAuthentication: true, prompt });
      if (!hex) return { ok: false, reason: 'no-key' };
      await this.store.set(KEYS.failedUnlocks, '0');
      return { ok: true, dataKey: fromHex(hex) };
    } catch (e) {
      return { ok: false, reason: 'cancelled', message: e instanceof Error ? e.message : String(e) };
    }
  }

  /** Seals a secret (the refresh token) with the data key, so it is readable only after unlock. */
  async sealSecret(dataKey: Uint8Array, name: string, value: string | null): Promise<void> {
    if (value === null) {
      await this.store.delete(name);
      return;
    }
    const sealed = await this.crypto.encrypt(dataKey, utf8.encode(value));
    await this.store.set(name, toHex(sealed));
  }

  async openSecret(dataKey: Uint8Array, name: string): Promise<string | null> {
    const hex = await this.store.get(name);
    if (!hex) return null;
    try {
      return utf8.decode(await this.crypto.decrypt(dataKey, fromHex(hex)));
    } catch {
      return null;
    }
  }

  /** Crypto-erase: destroy every wrapped copy of the data key (MOB-SEC-03; Spec, tech §4.4). */
  async eraseKeys(): Promise<void> {
    await this.store.delete(KEYS.pinRecord);
    await this.store.delete(KEYS.biometricKey, { requireAuthentication: true }).catch(() => undefined);
    await this.store.delete(`${KEYS.biometricKey}.on`);
    await this.store.delete(KEYS.refreshToken);
    await this.store.delete(KEYS.account);
    await this.store.delete(KEYS.offlineWindowEnd);
    await this.store.delete(KEYS.unsentCount);
    await this.store.delete(KEYS.deviceRevoked);
    await this.store.set(KEYS.failedUnlocks, '0');
  }
}

/** The database key as SQLCipher expects a raw key: x'<64 hex>' (Docs: SQLCipher PRAGMA key). */
export function sqlcipherKeyPragma(dataKey: Uint8Array): string {
  return `PRAGMA key = "x'${toHex(dataKey)}'"`;
}
