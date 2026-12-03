import type { Vault } from '@/core/security/vault';
import type { ServiceContext } from '@/services/context';

/**
 * What media services need: the service context plus the encrypted file vault (MOB-SEC-01).
 * The shell builds the vault after unlock (core/security/vault.ts with the platform's file store and
 * crypto) and passes it here.
 */
export interface MediaContext extends ServiceContext {
  vault: Vault;
}

/**
 * The session media works in while the store is unlocked. The sync engine's file step and the sync
 * handlers have no service context of their own (FeatureModule.fileStep and registerHandlers take no
 * session), so mediaFeature.onUnlocked binds the unlocked session (index.ts):
 *
 *   bindMedia({ ...s.ctx, vault: s.vault });
 *
 * The binding stays while the app is locked (uploads continue behind the lock screen) and is replaced
 * on the next unlock.
 * Unbound, the file step does nothing and the handlers skip the follow-up commands; the file step's
 * sweep queues them on the next sync after binding. No unsynced work is lost either way.
 */
let current: MediaContext | null = null;

export function bindMedia(ctx: MediaContext): () => void {
  current = ctx;
  return () => {
    if (current === ctx) current = null;
  };
}

export function boundMedia(): MediaContext | null {
  return current;
}

/** A uniform random number in [0, 1) from the context's secure random bytes (backoff jitter). */
export function randomUnit(ctx: Pick<ServiceContext, 'random'>): () => number {
  return () => {
    const b = ctx.random(4);
    return (((b[0]! << 24) >>> 0) + (b[1]! << 16) + (b[2]! << 8) + b[3]!) / 2 ** 32;
  };
}
