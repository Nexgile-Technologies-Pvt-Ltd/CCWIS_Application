import { nodeCrypto } from './node-crypto';
import { KEYS, KeyManager, sqlcipherKeyPragma, validPin, type SecureKeyStore } from './keys';
import { Vault, type FileStore } from './vault';

function memoryStore(): SecureKeyStore & { data: Map<string, string>; failBiometric: boolean } {
  const data = new Map<string, string>();
  const s = {
    data,
    failBiometric: false,
    async get(k: string, o?: { requireAuthentication?: boolean }) {
      if (o?.requireAuthentication && s.failBiometric) throw new Error('User cancelled');
      return data.get(k) ?? null;
    },
    async set(k: string, v: string) {
      data.set(k, v);
    },
    async delete(k: string) {
      data.delete(k);
    },
  };
  return s;
}

function memoryFiles(): FileStore & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    async write(p, b) {
      files.set(p, b);
    },
    async read(p) {
      const b = files.get(p);
      if (!b) throw new Error('missing');
      return b;
    },
    async remove(p) {
      files.delete(p);
    },
    async removeAll() {
      files.clear();
    },
    async exists(p) {
      return files.has(p);
    },
  };
}

describe('app PIN (MOB-AUTH-02)', () => {
  it('accepts six digits that are not repeated or a run', () => {
    expect(validPin('284913')).toBe(true);
    expect(validPin('111111')).toBe(false);
    expect(validPin('123456')).toBe(false);
    expect(validPin('654321')).toBe(false);
    expect(validPin('12345')).toBe(false);
    expect(validPin('12a456')).toBe(false);
  });
});

describe('data key protection (MOB-SEC-01, MOB-SEC-03)', () => {
  it('unlocks with the PIN and with biometrics, offline', async () => {
    const store = memoryStore();
    const keys = new KeyManager(store, nodeCrypto);
    const dk = keys.newDataKey();
    await keys.protect(dk, '284913', true);
    expect(await keys.biometricEnabled()).toBe(true);
    // The PIN record never holds the key in the clear.
    expect(store.data.get(KEYS.pinRecord)).not.toContain(Buffer.from(dk).toString('hex'));
    const byPin = await keys.unlockWithPin('284913');
    expect(byPin.ok && Buffer.from(byPin.dataKey).equals(Buffer.from(dk))).toBe(true);
    const byBio = await keys.unlockWithBiometric('Unlock');
    expect(byBio.ok && Buffer.from(byBio.dataKey).equals(Buffer.from(dk))).toBe(true);
    store.failBiometric = true;
    expect(await keys.unlockWithBiometric('Unlock')).toMatchObject({ ok: false, reason: 'cancelled' });
  });

  it('crypto-erases after the failed-attempt limit (D7 placeholder)', async () => {
    const store = memoryStore();
    const keys = new KeyManager(store, nodeCrypto, () => 3);
    await keys.protect(keys.newDataKey(), '284913', true);
    expect(await keys.unlockWithPin('000001')).toEqual({ ok: false, reason: 'wrong-pin', attemptsLeft: 2 });
    expect(await keys.unlockWithPin('000002')).toEqual({ ok: false, reason: 'wrong-pin', attemptsLeft: 1 });
    expect(await keys.unlockWithPin('000003')).toEqual({ ok: false, reason: 'erased' });
    expect(await keys.hasKey()).toBe(false);
    expect(store.data.has(KEYS.biometricKey)).toBe(false);
    expect(await keys.unlockWithPin('284913')).toEqual({ ok: false, reason: 'no-key' });
  });

  it('a correct PIN resets the failure count', async () => {
    const keys = new KeyManager(memoryStore(), nodeCrypto, () => 3);
    await keys.protect(keys.newDataKey(), '284913', false);
    await keys.unlockWithPin('000001');
    expect(await keys.attemptsLeft()).toBe(2);
    await keys.unlockWithPin('284913');
    expect(await keys.attemptsLeft()).toBe(3);
    expect(await keys.biometricEnabled()).toBe(false);
  });

  it('seals the refresh token with the data key', async () => {
    const store = memoryStore();
    const keys = new KeyManager(store, nodeCrypto);
    const dk = keys.newDataKey();
    await keys.sealSecret(dk, KEYS.refreshToken, 'refresh-abc');
    expect(store.data.get(KEYS.refreshToken)).not.toContain('refresh-abc');
    expect(await keys.openSecret(dk, KEYS.refreshToken)).toBe('refresh-abc');
    expect(await keys.openSecret(keys.newDataKey(), KEYS.refreshToken)).toBeNull();
  });

  it('builds the SQLCipher raw-key pragma', () => {
    expect(sqlcipherKeyPragma(new Uint8Array(32).fill(0xab))).toBe(`PRAGMA key = "x'${'ab'.repeat(32)}'"`);
  });
});

describe('file vault (MOB-ATT-01, MOB-ATT-04)', () => {
  it('encrypts each file with its own key and keeps the plaintext hash', async () => {
    const files = memoryFiles();
    const dk = nodeCrypto.randomBytes(32);
    const vault = new Vault(files, nodeCrypto, () => dk);
    const photo = new TextEncoder().encode('pretend JPEG bytes');
    const a = await vault.put('a', photo);
    const b = await vault.put('b', photo);
    expect(a.wrappedKey).not.toBe(b.wrappedKey);
    expect(Buffer.from(files.files.get(a.vaultPath)!).includes(Buffer.from('pretend'))).toBe(false);
    expect(a.sha256).toBe(await nodeCrypto.sha256Hex(photo));
    expect(new TextDecoder().decode(await vault.read(a))).toBe('pretend JPEG bytes');
    // Without the data key the file cannot be opened (crypto-erase).
    const other = new Vault(files, nodeCrypto, () => nodeCrypto.randomBytes(32));
    await expect(other.read(a)).rejects.toThrow();
  });
});
