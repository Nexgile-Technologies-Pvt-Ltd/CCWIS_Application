import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { routes } from '@/features/routes';
import { useSessionController, useSessionState, useSyncStatus } from '@/runtime/SessionProvider';
import { Icon, luminance, MIN_TOUCH, space, Text, useColors } from '@/ui';
import { barColours, barView } from './bar-view';

export { barColours, barView, type BarView } from './bar-view';

/**
 * The always-visible sync state (MOB-SYNC-01; Project Documentation §8.1): Online, Offline,
 * Syncing ("Sending 3 of 7") or Needs attention, with the count of unsent items. Tap for the sync center.
 */
export function SyncStatusBar({ topInset }: { topInset: number }) {
  const colors = useColors();
  const status = useSyncStatus();
  const state = useSessionState();
  const session = useSessionController();
  const router = useRouter();
  const v = barView(status, state.needsSignIn);
  const { bg, fg } = barColours(v.look, colors);
  const signInRequired = v.action === 'sign-in';
  const signingIn = signInRequired && state.busy;
  const title = signingIn ? 'Signing in…' : v.label;
  const extra = [status?.lowBandwidth ? 'Low bandwidth' : null, status?.clockWarning ? 'Check the device clock' : null].filter(Boolean).join(' · ');
  const label = [title, v.detail, extra].filter(Boolean).join('. ');
  return (
    <View style={{ backgroundColor: bg, paddingTop: topInset }}>
      {/* The phone's clock and battery icons sit on the bar: light icons when its text is light. */}
      <StatusBar style={luminance(fg) > luminance(bg) ? 'light' : 'dark'} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={signInRequired ? 'Opens the sign-in page' : 'Opens the sync center'}
        accessibilityLiveRegion="polite"
        accessibilityState={signingIn ? { busy: true, disabled: true } : undefined}
        disabled={signingIn}
        onPress={() => (signInRequired ? void session.signIn() : router.navigate(routes.syncCenter() as never))}
        style={styles.bar}
      >
        <Icon name={v.icon} size={20} color={fg} />
        <Text variant="label" color={fg} style={styles.label} numberOfLines={1}>
          {title}
        </Text>
        {v.detail || extra ? (
          <Text variant="caption" color={fg} numberOfLines={1} style={styles.detail}>
            {[v.detail, extra].filter(Boolean).join(' · ')}
          </Text>
        ) : null}
        <Icon name="chevron-right" size={20} color={fg} />
      </Pressable>
      {signInRequired && state.message ? (
        <Text variant="small" color={fg} accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.signInMessage}>
          {state.message}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.xs },
  label: { flexShrink: 1 },
  detail: { flex: 1, textAlign: 'right' },
  signInMessage: { paddingHorizontal: space.lg, paddingBottom: space.sm },
});
