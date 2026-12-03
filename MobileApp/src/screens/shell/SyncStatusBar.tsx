import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { SyncStatus } from '@/core/sync/engine';
import { routes } from '@/features/routes';
import { useSessionController, useSessionState, useSyncStatus } from '@/runtime/SessionProvider';
import { colors, Icon, MIN_TOUCH, space, Text, type IconName } from '@/ui';

/**
 * The always-visible sync state (MOB-SYNC-01; Project Documentation §8.1): Online, Offline,
 * Syncing ("Sending 3 of 7") or Needs attention, with the count of unsent items. Tap for the sync center.
 */
export interface BarView {
  label: string;
  detail: string | null;
  icon: IconName;
  bg: string;
  fg: string;
  action: 'sync-center' | 'sign-in';
}

export function barView(s: SyncStatus | null, needsSignIn: boolean): BarView {
  const unsent = s?.counts.unsent ?? 0;
  const waiting = unsent > 0 ? `${unsent} waiting to send` : 'All work sent';
  if (needsSignIn || s?.blocked === 'auth-required')
    return { label: 'Sign in to send your work.', detail: unsent ? `${unsent} waiting` : null, icon: 'account-key', bg: colors.warningLight, fg: colors.ink, action: 'sign-in' };
  if (s?.blocked === 'update-required')
    return { label: 'Update the app to send your work.', detail: waiting, icon: 'update', bg: colors.warningLight, fg: colors.ink, action: 'sync-center' };
  if (s?.blocked === 'revoked')
    return { label: 'This device can no longer send to CCWIS.', detail: waiting, icon: 'cancel', bg: colors.errorLight, fg: colors.error, action: 'sync-center' };
  if (s && s.counts.attention > 0)
    return {
      label: `Needs attention: ${s.counts.attention}`,
      detail: waiting,
      icon: 'alert-circle',
      bg: colors.error,
      fg: colors.white,
      action: 'sync-center',
    };
  if (s?.syncing)
    return {
      label: s.progress && s.progress.total > 0 ? `Sending ${Math.min(s.progress.sent + 1, s.progress.total)} of ${s.progress.total}` : 'Syncing',
      detail: null,
      icon: 'sync',
      bg: colors.primaryLight,
      fg: colors.primaryDark,
      action: 'sync-center',
    };
  if (s?.reachability === 'offline')
    return { label: 'Offline', detail: waiting, icon: 'cloud-off-outline', bg: colors.ink, fg: colors.white, action: 'sync-center' };
  if (s?.reachability === 'online')
    return { label: 'Online', detail: waiting, icon: 'cloud-check-outline', bg: colors.successLight, fg: colors.successDark, action: 'sync-center' };
  return { label: 'Checking CCWIS…', detail: waiting, icon: 'cloud-sync-outline', bg: colors.background, fg: colors.text, action: 'sync-center' };
}

export function SyncStatusBar({ topInset }: { topInset: number }) {
  const status = useSyncStatus();
  const state = useSessionState();
  const session = useSessionController();
  const router = useRouter();
  const v = barView(status, state.needsSignIn);
  const extra = [status?.lowBandwidth ? 'Low bandwidth' : null, status?.clockWarning ? 'Check the device clock' : null].filter(Boolean).join(' · ');
  const label = [v.label, v.detail, extra].filter(Boolean).join('. ');
  return (
    <View style={{ backgroundColor: v.bg, paddingTop: topInset }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={v.action === 'sign-in' ? 'Opens the sign-in page' : 'Opens the sync center'}
        accessibilityLiveRegion="polite"
        onPress={() => (v.action === 'sign-in' ? void session.signIn() : router.navigate(routes.syncCenter() as never))}
        style={styles.bar}
      >
        <Icon name={v.icon} size={20} color={v.fg} />
        <Text variant="label" color={v.fg} style={styles.label} numberOfLines={1}>
          {v.label}
        </Text>
        {v.detail || extra ? (
          <Text variant="caption" color={v.fg} numberOfLines={1} style={styles.detail}>
            {[v.detail, extra].filter(Boolean).join(' · ')}
          </Text>
        ) : null}
        <Icon name="chevron-right" size={20} color={v.fg} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { minHeight: MIN_TOUCH - 4, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.xs },
  label: { flexShrink: 1 },
  detail: { flex: 1, textAlign: 'right' },
});
