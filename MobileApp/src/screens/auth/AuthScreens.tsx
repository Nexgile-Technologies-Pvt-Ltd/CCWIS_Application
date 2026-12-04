import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { validPin } from '@/core/security/keys';
import { formatDateTime } from '@/core/util/time';
import { biometricCapability } from '@/platform/device';
import { useSessionController, useSessionState } from '@/runtime/SessionProvider';
import type { SessionState } from '@/runtime/session';
import { Banner, Button, colors, elevation, Icon, MAX_READABLE_WIDTH, PinPad, radius, space, Text, Toggle, useLayout } from '@/ui';

/**
 * Sign-in, first PIN and unlock (MOB-AUTH-01..06; Project Documentation §8.1). One component per
 * phase of the session; src/app/(auth)/sign-in.tsx and the lock overlay show them.
 */

const ERASED: Record<NonNullable<SessionState['erasedReason']>, string> = {
  wipe: 'Your agency erased the CCWIS data on this device. Sign in to continue.',
  'failed-unlocks': 'Too many wrong PINs. The CCWIS data on this device was erased. Sign in to start again.',
  'sign-out': 'You signed out. The CCWIS data on this device was erased.',
  'user-change': 'The previous worker’s data was removed from this device.',
};

export function AuthGate() {
  const state = useSessionState();
  switch (state.phase) {
    case 'set-pin':
      return <SetPinScreen />;
    case 'locked':
      return <UnlockScreen />;
    case 'expired':
      return <SignInScreen expired />;
    case 'starting':
      return <AuthFrame>{null}</AuthFrame>;
    default:
      return <SignInScreen />;
  }
}

function AuthFrame({ children }: { children: React.ReactNode }) {
  const layout = useLayout();
  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.fill} behavior="padding">
        <ScrollView contentContainerStyle={[styles.scroll, { paddingHorizontal: layout.gutter }]} keyboardShouldPersistTaps="handled">
          <View style={styles.inner}>
            <View style={styles.brand}>
              <View style={styles.mark}>
                <Icon name="shield-account" size={34} color={colors.white} />
              </View>
              <Text variant="title">CCWIS Field</Text>
            </View>
            {children}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function SignInScreen({ expired }: { expired?: boolean }) {
  const state = useSessionState();
  const session = useSessionController();
  return (
    <AuthFrame>
      {expired && state.deviceRevoked ? (
        <Banner tone="error" title="This device can no longer use CCWIS">
          Your agency stopped this device. Your work is kept on this device, encrypted, and sends once the service desk lets the device in again and you sign in.
        </Banner>
      ) : expired ? (
        <Banner tone="warning" title="Connect and sign in">
          {`Your offline time ended${state.offlineWindowEnd ? ` on ${formatDateTime(state.offlineWindowEnd, Intl.DateTimeFormat().resolvedOptions().timeZone)}` : ''}. Your work is kept on this device, encrypted, and sends after you sign in.`}
        </Banner>
      ) : (
        <Text muted center>Sign in with your agency account. You need a connection for this step; after it you can work offline.</Text>
      )}
      {state.erasedReason ? <Banner tone="info">{ERASED[state.erasedReason]}</Banner> : null}
      {state.message ? <Banner tone="error">{state.message}</Banner> : null}
      <Button
        label={state.busy ? 'Signing in…' : 'Sign in'}
        icon="login"
        busy={state.busy}
        block
        hint="Opens your agency's sign-in page in the browser"
        onPress={() => void session.signIn()}
      />
      {expired && state.account ? (
        <Text variant="small" muted center>
          {`Signed in on this device: ${state.account.displayName}`}
        </Text>
      ) : null}
    </AuthFrame>
  );
}

export function SetPinScreen() {
  const state = useSessionState();
  const session = useSessionController();
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [step, setStep] = useState<'choose' | 'confirm'>('choose');
  const [error, setError] = useState<string | null>(null);
  const [bio, setBio] = useState<{ available: boolean; label: string } | null>(null);
  const [useBio, setUseBio] = useState(true);

  useEffect(() => {
    let live = true;
    void biometricCapability().then((b) => live && setBio(b));
    return () => {
      live = false;
    };
  }, []);

  const onFirst = (v: string) => {
    setFirst(v);
    setError(null);
    if (v.length === 6) {
      if (!validPin(v)) {
        setError('Choose 6 digits that are not all the same or in a simple sequence.');
        setFirst('');
        return;
      }
      setStep('confirm');
    }
  };
  const onSecond = (v: string) => {
    setSecond(v);
    setError(null);
    if (v.length === 6) {
      if (v !== first) {
        setError('The PINs did not match. Choose your PIN again.');
        setFirst('');
        setSecond('');
        setStep('choose');
        return;
      }
      void session.setPin(v, !!bio?.available && useBio);
    }
  };

  return (
    <AuthFrame>
      <Text variant="heading" center>{step === 'choose' ? 'Choose an app PIN' : 'Enter the PIN again'}</Text>
      <Text muted center>
        {`${state.account?.displayName ?? 'You'}, this 6-digit PIN unlocks CCWIS Field on this device, also without a connection. It is not your agency password.`}
      </Text>
      {error || state.message ? <Banner tone="error">{error ?? state.message}</Banner> : null}
      <PinPad value={step === 'choose' ? first : second} onChange={step === 'choose' ? onFirst : onSecond} disabled={state.busy} />
      {bio?.available ? (
        <Toggle
          label={`Unlock with ${bio.label}`}
          detail="Use one method your phone offers, or enter your app PIN."
          value={useBio}
          onChange={setUseBio}
        />
      ) : null}
      {state.busy ? <Text center muted>Setting up this device…</Text> : null}
    </AuthFrame>
  );
}

export function UnlockScreen() {
  const state = useSessionState();
  const session = useSessionController();
  const [pin, setPin] = useState('');
  const [bioLabel, setBioLabel] = useState('biometrics');

  useEffect(() => {
    let live = true;
    void biometricCapability().then((b) => live && setBioLabel(b.label));
    return () => {
      live = false;
    };
  }, []);

  // Offer biometrics once when the lock screen appears with the app in front.
  useEffect(() => {
    if (!state.biometricEnabled) return;
    if (AppState.currentState === 'active') void session.unlockWithBiometric('Unlock CCWIS Field');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onPin = (v: string) => {
    setPin(v);
    if (v.length === 6) {
      void session.unlockWithPin(v).finally(() => setPin(''));
    }
  };

  const low = state.attemptsLeft !== null && state.attemptsLeft <= 3;
  return (
    <AuthFrame>
      <Text variant="heading" center>Locked</Text>
      {state.busy ? (
        // Checking the PIN and opening the encrypted store take a few seconds: say so, in the same line.
        <View style={styles.status} accessible accessibilityRole="progressbar" accessibilityLabel="Unlocking" accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.primary} />
          <Text muted>Unlocking…</Text>
        </View>
      ) : (
        <Text muted center>{state.account ? `${state.account.displayName}, enter your app PIN.` : 'Enter your app PIN.'}</Text>
      )}
      {state.message ? <Banner tone={state.message.startsWith('Signed in') ? 'success' : 'error'}>{state.message}</Banner> : null}
      {!state.message && low ? (
        <Banner tone="warning">{`${state.attemptsLeft} attempts left before this device erases its CCWIS data.`}</Banner>
      ) : null}
      <PinPad value={pin} onChange={onPin} disabled={state.busy} />
      {state.biometricEnabled ? (
        <Button
          kind="secondary"
          icon="fingerprint"
          label={`Unlock with ${bioLabel}`}
          block
          disabled={state.busy}
          onPress={() => void session.unlockWithBiometric('Unlock CCWIS Field')}
        />
      ) : null}
      <Button
        kind="quiet"
        label="Sign in as a different worker"
        hint="Only possible after this worker's work has been sent"
        disabled={state.busy}
        onPress={() => void session.signIn()}
      />
    </AuthFrame>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  fill: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: 'center', paddingVertical: space.xxl },
  inner: { width: '100%', maxWidth: Math.min(MAX_READABLE_WIDTH, 440), alignSelf: 'center', gap: space.lg },
  brand: { alignItems: 'center', gap: space.md, marginBottom: space.lg },
  status: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, minHeight: 24 },
  mark: { width: 64, height: 64, borderRadius: radius.xl, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', ...elevation.raised },
});
