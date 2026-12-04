import type { SyncStatus } from '@/core/sync/engine';
import type { Palette } from '@/ui/tokens';
import type { IconName } from '@/ui/components/Icon';
import type { Tone } from '@/ui/components/Badge';

/**
 * What the sync status bar says (MOB-SYNC-01; Project Documentation §8.1): Online, Offline, Syncing
 * ("Sending 3 of 7") or Needs attention, with the count of unsent items. Pure, for tests.
 */
export type BarLook = 'sign-in' | 'update' | 'revoked' | 'attention' | 'syncing' | 'offline' | 'online' | 'checking';

export interface BarView {
  label: string;
  detail: string | null;
  compactLabel: string;
  compactTone: Tone;
  requiresAction: boolean;
  unsent: number;
  icon: IconName;
  look: BarLook;
  action: 'sync-center' | 'sign-in';
}

/**
 * The bar's background and text colours in the current appearance. Offline stands out on either appearance:
 * the inverse surface, dark in light mode and light in dark mode.
 */
export function barColours(look: BarLook, c: Palette): { bg: string; fg: string } {
  switch (look) {
    case 'sign-in':
    case 'update':
      return { bg: c.warningLight, fg: c.text };
    case 'revoked':
      return { bg: c.errorLight, fg: c.error };
    case 'attention':
      return { bg: c.error, fg: c.onError };
    case 'syncing':
      return { bg: c.primaryLight, fg: c.primaryDark };
    case 'offline':
      return { bg: c.inverse, fg: c.onInverse };
    case 'online':
      return { bg: c.successLight, fg: c.successDark };
    case 'checking':
      return { bg: c.background, fg: c.text };
  }
}

export function barView(s: SyncStatus | null, needsSignIn: boolean): BarView {
  const unsent = s?.counts.unsent ?? 0;
  const waiting = unsent > 0 ? `${unsent} waiting to send` : 'All work sent';
  const routine = { unsent, requiresAction: false, action: 'sync-center' } as const;
  const attention = { ...routine, requiresAction: true } as const;
  if (needsSignIn || s?.blocked === 'auth-required')
    return {
      ...attention,
      compactLabel: 'Sign in',
      compactTone: 'warning',
      label: 'Sign in to send your work.',
      detail: unsent ? `${unsent} waiting` : null,
      icon: 'account-key',
      look: 'sign-in',
      action: 'sign-in',
    };
  if (s?.blocked === 'update-required')
    return {
      ...attention,
      compactLabel: 'Update',
      compactTone: 'warning',
      label: 'Update the app to send your work.',
      detail: waiting,
      icon: 'update',
      look: 'update',
    };
  if (s?.blocked === 'revoked')
    return {
      ...attention,
      compactLabel: 'Blocked',
      compactTone: 'error',
      label: 'This device can no longer send to CCWIS.',
      detail: waiting,
      icon: 'cancel',
      look: 'revoked',
    };
  if (s && s.counts.attention > 0)
    return {
      ...attention,
      compactLabel: 'Attention',
      compactTone: 'error',
      label: `Needs attention: ${s.counts.attention}`,
      detail: waiting,
      icon: 'alert-circle',
      look: 'attention',
    };
  if (s?.syncing)
    return {
      ...routine,
      compactLabel: 'Syncing',
      compactTone: 'info',
      label: s.progress && s.progress.total > 0 ? `Sending ${Math.min(s.progress.sent + 1, s.progress.total)} of ${s.progress.total}` : 'Syncing',
      detail: null,
      icon: 'sync',
      look: 'syncing',
    };
  if (s?.reachability === 'offline')
    return { ...routine, label: 'Offline', compactLabel: 'Offline', compactTone: 'warning', detail: waiting, icon: 'cloud-off-outline', look: 'offline' };
  if (s?.reachability === 'online')
    return { ...routine, label: 'Online', compactLabel: 'Online', compactTone: 'success', detail: waiting, icon: 'cloud-check-outline', look: 'online' };
  return { ...routine, label: 'Checking CCWIS…', compactLabel: 'Checking', compactTone: 'neutral', detail: waiting, icon: 'cloud-sync-outline', look: 'checking' };
}
