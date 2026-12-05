import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { routes } from '@/features/routes';
import { useSessionController, useSessionState, useSyncStatus } from '@/runtime/SessionProvider';
import { Icon, MIN_TOUCH, space, Text, useColors } from '@/ui';
import { barColours, barView } from './bar-view';

export function useSyncStatusView() {
  const status = useSyncStatus();
  const state = useSessionState();
  const view = barView(status, state.needsSignIn);
  const description = [
    view.label.replace(/\.$/, ''),
    `${view.waitingCount} waiting to send`,
    status?.lowBandwidth ? 'Low bandwidth' : null,
    status?.clockWarning ? 'Check the device clock' : null,
  ].filter(Boolean).join(', ');
  return {
    view,
    description,
    clockWarning: status?.clockWarning ?? false,
    signingIn: view.action === 'sign-in' && state.busy,
    signInMessage: view.action === 'sign-in' ? state.message : null,
  };
}

/** Actionable sync problems stay visible above the current screen. */
export function SyncAttentionBanner() {
  const colors = useColors();
  const { view, clockWarning, signingIn, signInMessage } = useSyncStatusView();
  const session = useSessionController();
  const router = useRouter();
  if (!view.requiresAction && !clockWarning) return null;

  const signIn = view.action === 'sign-in';
  const label = signingIn ? 'Signing in…' : view.requiresAction ? view.label : 'Check the device clock';
  const detail = view.detail ?? `${view.waitingCount} waiting to send`;
  const { bg, fg } = view.requiresAction
    ? barColours(view.look, colors)
    : { bg: colors.warningLight, fg: colors.warningDark };

  return (
    <SafeAreaView edges={['left', 'right']} style={{ backgroundColor: bg }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label.replace(/\.$/, '')}. ${detail}`}
        accessibilityHint={signIn ? 'Opens the sign-in page' : 'Opens the sync center'}
        accessibilityLiveRegion="polite"
        accessibilityState={signingIn ? { busy: true, disabled: true } : undefined}
        disabled={signingIn}
        onPress={() => (signIn ? void session.signIn() : router.navigate(routes.syncCenter() as Href))}
        style={styles.banner}
      >
        <Icon name={view.requiresAction ? view.icon : 'clock-alert-outline'} size={20} color={fg} />
        <View style={styles.message}>
          <Text variant="label" color={fg}>{label}</Text>
          <Text variant="caption" color={fg}>{detail}</Text>
        </View>
        <Icon name="chevron-right" size={20} color={fg} />
      </Pressable>
      {signInMessage ? (
        <Text variant="small" color={fg} accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.signInMessage}>
          {signInMessage}
        </Text>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  banner: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.xs },
  message: { flex: 1 },
  signInMessage: { paddingHorizontal: space.lg, paddingBottom: space.sm },
});
