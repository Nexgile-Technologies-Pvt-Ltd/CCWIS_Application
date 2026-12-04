import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { formatDateTime } from '@/core/util/time';
import { menuLinks } from '@/features/registry';
import { RadioRow } from '@/features/visits/ui/Choice';
import { chooseAppearancePreference } from '@/platform/appearance-preference';
import { biometricCapability, appVersion } from '@/platform/device';
import { useAppSession, useLiveQuery, useSessionController, useSessionState, useSyncStatus } from '@/runtime/SessionProvider';
import { plural } from '@/screens/format';
import {
  APPEARANCE_PREFERENCES,
  type AppearancePreference,
  Badge,
  Banner,
  Button,
  Card,
  ConfirmationCard,
  Icon,
  type IconName,
  KeyValue,
  ListGroup,
  ListRow,
  makeStyles,
  radius,
  Screen,
  Section,
  space,
  Text,
  Toggle,
  useAppearancePreference,
  useColors,
} from '@/ui';

const THEME_LABELS: Record<AppearancePreference, string> = { system: 'System preference (default)', light: 'Light', dark: 'Dark' };

const SIGN_OUT_DETAILS = 'Signing out erases all CCWIS data from this device. It is only possible when all your work has been sent.';

/**
 * More: the features' own screens (approvals, alerts, safety...), security settings, the theme, lock
 * and sign-out (MOB-AUTH-02, -03, -05), and about this device.
 */
export default function MoreScreen() {
  const colors = useColors();
  const styles = useStyles();
  const s = useAppSession();
  const session = useSessionController();
  const state = useSessionState();
  const status = useSyncStatus();
  const router = useRouter();
  const [bio, setBio] = useState<{ available: boolean; label: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [signOutMessage, setSignOutMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const theme = useAppearancePreference();
  const [themeMessage, setThemeMessage] = useState<string | null>(null);
  const links = menuLinks();
  const badges = useLiveQuery(
    async ({ ctx }) => Promise.all(links.map((l) => (l.badge ? l.badge(ctx).catch(() => 0) : Promise.resolve(0)))),
    ['approval_item', 'notification', 'safety_check', 'assessment', 'outbox'],
    [],
  );

  useEffect(() => {
    let live = true;
    void biometricCapability().then((b) => live && setBio(b));
    return () => {
      live = false;
    };
  }, []);

  const startSignOut = async () => {
    setSignOutMessage(null);
    const unsent = await session.unsentCount();
    if (unsent > 0) {
      setSignOutMessage(
        `You have ${plural(unsent, 'item')} not yet sent to CCWIS. Sign-out is possible once they are sent, so no work is lost. Connect and use Sync now.`,
      );
      return;
    }
    setConfirm(true);
  };

  const chooseTheme = (next: AppearancePreference) => {
    setThemeMessage(null);
    chooseAppearancePreference(next).catch(() => setThemeMessage('The theme is used now, but this phone could not keep it for the next start.'));
  };

  const signOut = async () => {
    setBusy(true);
    const r = await session.signOut();
    setBusy(false);
    if (!r.ok) {
      setConfirm(false);
      setSignOutMessage(`You have ${plural(r.unsent, 'item')} not yet sent to CCWIS. Sign-out is possible once they are sent.`);
    }
  };

  return (
    <Screen scrollKey="tab:more">
      <Card style={styles.profile}>
        <View style={styles.profileHead}>
          <View style={styles.profileIcon}><Icon name="account-outline" color={colors.primary} size={25} /></View>
          <View style={styles.profileName}>
            <Text variant="heading">{s.account.displayName}</Text>
            <Text variant="small" muted>{s.account.agencyName}</Text>
          </View>
        </View>
        {state.offlineWindowEnd ? (
          <KeyValue label="Offline until" value={formatDateTime(state.offlineWindowEnd, s.ctx.timeZone)} />
        ) : null}
        <Text variant="small" muted>
          Each online sign-in or sync renews the time you can work offline.
        </Text>
        <Button kind="secondary" icon="lock-outline" label="Lock now" block onPress={() => void session.lock()} />
      </Card>

      {links.length > 0 ? (
        <Section>
          <ListGroup>
            {links.map((l, i) => {
              const count = badges.data?.[i] ?? 0;
              return (
                <ListRow
                  key={l.key}
                  icon={l.icon as IconName}
                  title={l.label}
                  trailing={count > 0 ? <Badge label={String(count)} tone="info" style={styles.count} /> : null}
                  accessibilityLabel={l.key === 'alerts' && count > 0 ? `${l.label}, ${count} unread` : undefined}
                  onPress={() => router.push(l.href as Href)}
                  last={i === links.length - 1}
                />
              );
            })}
          </ListGroup>
        </Section>
      ) : null}

      <Section title="Security">
        <Card>
          {bio?.available ? (
            <Toggle
              label={`Unlock with ${bio.label}`}
              detail="Use one method your phone offers, or enter your app PIN."
              value={state.biometricEnabled}
              onChange={(on) => void session.setBiometric(on)}
            />
          ) : (
            <Text variant="small" muted>
              Biometric unlock is not set up on this device. You unlock with your app PIN.
            </Text>
          )}
          <Text variant="small" muted>
            {`CCWIS Field locks after ${Math.round(s.settings.inactivityLockSeconds / 60)} minutes without use and after ${Math.round(
              s.settings.backgroundLockSeconds / 60,
            )} minutes in the background. Screenshots are blocked where the device allows.`}
          </Text>
        </Card>
      </Section>

      <Section title="Theme">
        <Card>
          <View accessibilityRole="radiogroup" accessibilityLabel="Theme" style={styles.themes}>
            {APPEARANCE_PREFERENCES.map((p) => (
              <RadioRow key={p} label={THEME_LABELS[p]} selected={theme === p} onSelect={() => chooseTheme(p)} />
            ))}
          </View>
          <Text variant="small" muted>{"System preference follows your phone's light or dark setting, also when it changes."}</Text>
          {themeMessage ? <Banner tone="warning">{themeMessage}</Banner> : null}
        </Card>
      </Section>

      <Section title="Sign out">
        {confirm ? (
          <ConfirmationCard
            icon="logout"
            title="Sign out and erase CCWIS data from this device?"
            description={SIGN_OUT_DETAILS}
            cancelLabel="Cancel"
            confirmLabel="Sign out and erase"
            busy={busy}
            onCancel={() => setConfirm(false)}
            onConfirm={() => void signOut()}
          />
        ) : (
          <Card>
            <Text variant="small" muted>{SIGN_OUT_DETAILS}</Text>
            {signOutMessage ? <Banner tone="warning">{signOutMessage}</Banner> : null}
            <Button kind="secondary" icon="logout" label="Sign out" onPress={() => void startSignOut()} />
          </Card>
        )}
      </Section>

      <Section title="About">
        <Card>
          <KeyValue label="App version" value={appVersion()} />
          <KeyValue label="Device ID" value={s.ctx.deviceId} />
          <KeyValue label="Agency time zone" value={s.ctx.timeZone} />
          {status?.blocked === 'update-required' ? <Banner tone="warning">Update the app to send your work.</Banner> : null}
        </Card>
      </Section>
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  profile: { gap: space.md },
  themes: { gap: space.xxs },
  profileHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderBottomColor: colors.divider, borderBottomWidth: 1, paddingBottom: space.md },
  profileIcon: { width: 48, height: 48, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryLight },
  profileName: { flex: 1, gap: space.xxs },
  count: { minWidth: space.xl, minHeight: space.xl, justifyContent: 'center', paddingHorizontal: space.xs },
}));
