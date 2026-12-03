import { useEffect, useMemo, useState } from 'react';
import { toBase64 } from '@/core/security/crypto';
import { useAppSession } from '@/runtime/SessionProvider';
import { readFile, readPreview, type MediaContext } from '../api';

/** The media services' context for the unlocked session: the service context and the vault. */
export function useMediaContext(): MediaContext {
  const s = useAppSession();
  return useMemo(() => ({ ...s.ctx, vault: s.vault }), [s]);
}

/**
 * A photo or preview from the vault as a data URI for <Image>. The bytes are decrypted into memory
 * only: no plain copy is written to the file system (MOB-SEC-01).
 */
export function useVaultImage(attachmentId: string | null | undefined, which: 'preview' | 'full', contentType = 'image/jpeg') {
  const ctx = useMediaContext();
  const [state, setState] = useState<{ key: string | null; uri: string | null; failed: boolean }>({ key: null, uri: null, failed: false });
  const key = attachmentId ? `${attachmentId}:${which}` : null;

  useEffect(() => {
    if (!attachmentId || !key) return;
    let live = true;
    const read = which === 'preview' ? readPreview(ctx, attachmentId) : readFile(ctx, attachmentId);
    read.then(
      (bytes) => {
        if (live) setState({ key, uri: bytes ? toDataUri(bytes, which === 'preview' ? 'image/jpeg' : contentType) : null, failed: false });
      },
      () => {
        if (live) setState({ key, uri: null, failed: true });
      },
    );
    return () => {
      live = false;
    };
  }, [ctx, attachmentId, which, contentType, key]);

  // A result for another file is never shown while the next one loads.
  return state.key === key ? { uri: state.uri, failed: state.failed, loading: false } : { uri: null, failed: false, loading: !!key };
}

export function toDataUri(bytes: Uint8Array, contentType: string): string {
  return `data:${contentType};base64,${bytesToBase64(bytes)}`;
}

/** Hermes has btoa; build its binary string in chunks so large files stay fast. */
export function bytesToBase64(bytes: Uint8Array): string {
  const btoa = (globalThis as { btoa?: (s: string) => string }).btoa;
  if (typeof btoa !== 'function') return toBase64(bytes);
  const parts: string[] = [];
  const CHUNK = 0x4000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    parts.push(String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK))));
  }
  return btoa(parts.join(''));
}
