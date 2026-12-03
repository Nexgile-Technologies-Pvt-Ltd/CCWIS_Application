import { File } from 'expo-file-system';

/**
 * Files the camera, scanner, recorder, image tool and picker leave in the app's cache directory
 * (expo-camera and expo-image-manipulator write there, per their SDK 58 docs). They are read once into
 * memory, sealed into the vault by the caller, and deleted at once, so nothing stays in caches or
 * temporary files (MOB-SEC-01).
 */
export async function takeFile(uri: string): Promise<{ bytes: Uint8Array; type: string | null }> {
  const f = new File(uri);
  try {
    const bytes = await f.bytes();
    const type = typeof f.type === 'string' && f.type ? f.type : null;
    return { bytes, type };
  } finally {
    discardFile(uri);
  }
}

/** Deletes a temporary file; missing files and failures are ignored. */
export function discardFile(uri: string | null | undefined): void {
  if (!uri) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // Already gone, or not a file the app owns.
  }
}

/** Reads a temporary file without deleting it (the image tool still needs the source). */
export async function readFile(uri: string): Promise<{ bytes: Uint8Array; type: string | null; size: number | null }> {
  const f = new File(uri);
  const bytes = await f.bytes();
  return { bytes, type: typeof f.type === 'string' && f.type ? f.type : null, size: f.size ?? bytes.byteLength };
}

/** The file's size without reading it, when the platform knows it. */
export function sizeOf(uri: string): number | null {
  try {
    return new File(uri).size ?? null;
  } catch {
    return null;
  }
}
