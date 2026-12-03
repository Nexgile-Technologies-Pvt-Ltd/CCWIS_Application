import { fromHex, toHex } from '../util/ids';
import type { CryptoProvider } from './crypto';

/**
 * The file vault (MOB-ATT-01, MOB-ATT-04, MOB-SEC-01): each file is encrypted with its own AES-GCM
 * key, and that key is wrapped by the data key. Files live in app-private storage only; the SHA-256
 * of the original bytes is kept so CCWIS's hash can be matched after upload.
 */
export interface FileStore {
  write(path: string, bytes: Uint8Array): Promise<void>;
  read(path: string): Promise<Uint8Array>;
  remove(path: string): Promise<void>;
  /** Deletes the whole vault (after the keys are gone). */
  removeAll(): Promise<void>;
  exists(path: string): Promise<boolean>;
}

export interface VaultEntry {
  vaultPath: string;
  wrappedKey: string;
  sha256: string;
  sizeBytes: number;
}

export class Vault {
  constructor(
    private readonly files: FileStore,
    private readonly crypto: CryptoProvider,
    private readonly dataKey: () => Uint8Array,
  ) {}

  async put(id: string, bytes: Uint8Array): Promise<VaultEntry> {
    const fileKey = this.crypto.randomBytes(32);
    const sealed = await this.crypto.encrypt(fileKey, bytes);
    const wrapped = await this.crypto.encrypt(this.dataKey(), fileKey);
    const vaultPath = `${id}.bin`;
    await this.files.write(vaultPath, sealed);
    return { vaultPath, wrappedKey: toHex(wrapped), sha256: await this.crypto.sha256Hex(bytes), sizeBytes: bytes.byteLength };
  }

  async read(entry: Pick<VaultEntry, 'vaultPath' | 'wrappedKey'>): Promise<Uint8Array> {
    const fileKey = await this.crypto.decrypt(this.dataKey(), fromHex(entry.wrappedKey));
    return this.crypto.decrypt(fileKey, await this.files.read(entry.vaultPath));
  }

  async remove(entry: Pick<VaultEntry, 'vaultPath'>): Promise<void> {
    await this.files.remove(entry.vaultPath);
  }
}
