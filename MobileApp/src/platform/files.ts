import { Directory, File, Paths } from 'expo-file-system';
import type { FileStore } from '@/core/security/vault';

/**
 * App-private storage for the encrypted file vault (MOB-ATT-01). Nothing is written to the photo
 * library or shared storage. Files are sealed before they are written (core/security/vault.ts).
 */
const root = () => new Directory(Paths.document, 'vault');

function fileAt(path: string): File {
  if (path.includes('/') || path.includes('..')) throw new Error('INVALID_VAULT_PATH');
  return new File(root(), path);
}

export const vaultFiles: FileStore = {
  async write(path, bytes) {
    root().create({ idempotent: true, intermediates: true });
    const f = fileAt(path);
    if (!f.exists) f.create();
    await f.write(bytes);
  },
  async read(path) {
    return fileAt(path).bytes();
  },
  async remove(path) {
    const f = fileAt(path);
    if (f.exists) f.delete();
  },
  async removeAll() {
    const d = root();
    if (d.exists) d.delete();
  },
  async exists(path) {
    return fileAt(path).exists;
  },
};

/** Total bytes in the vault, for the storage limit (MOB-ATT-07, maxFilesBytes). */
export function vaultSize(): number {
  const d = root();
  return d.exists ? (d.size ?? 0) : 0;
}
