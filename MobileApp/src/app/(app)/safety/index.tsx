import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { formatDateTime, formatTime } from '@/core/util/time';
import { routes } from '@/features/routes';
import {
  checkOut,
  safetyDevice,
  safetyOverview,
  SAFETY_PLACEHOLDERS,
  startEmergency,
  type EmergencyResult,
  type VisitView,
} from '@/features/safety';
import type { EmergencyCall } from '@/features/safety/repo';
import { openAppSettings } from '@/platform/launcher';
import { useAppSession, useLiveQuery } from '@/runtime/SessionProvider';
import { durationText, minutesLeftText, PhaseBadge, SendBadge } from '@/screens/safety/parts';
import { plural } from '@/screens/format';
import { Banner, Button, Card, EmptyState, KeyValue, ListGroup, ListRow, LoadingState, Screen, Section, space, Text, useColors } from '@/ui';

/**
 * Visit safety (MOB-SAFE-01..03): the emergency control, the visit in progress with its check-out,
 * and recent visits with whether CCWIS has them. Reads the encrypted store, so it works offline.
 */
export default function SafetyScreen() {
  const colors = useColors();
  const s = useAppSession();
  const router = useRouter();
  const params = useLocalSearchParams<{ reminder?: string }>();
  const tz = s.ctx.timeZone;
  const q = useLiveQuery(
    async ({ ctx }) => {
      const d = safetyDevice();
      const overview = await safetyOverview(ctx);
      const tracking = overview.open?.check.locationConsent && d ? await d.tracker.isRunning().catch(() => false) : false;
      return { overview, tracking, now: ctx.clock.now() };
    },
    ['safety_check', 'location_point', 'outbox', 'case_record'],
    [],
  );

  // Minutes left move on without a database change.
  const { reload } = q;
  useEffect(() => {
    const t = setInterval(reload, 30_000);
    return () => clearInterval(t);
  }, [reload]);

  const [calling, setCalling] = useState<EmergencyCall | null>(null);
  const [emergency, setEmergency] = useState<EmergencyResult | null>(null);
  const [checkingOut, setCheckingOut] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const call = async (kind: EmergencyCall) => {
    const d = safetyDevice();
    if (!d) {
      setMessage('This phone cannot place the call from the app. Call 911 from your phone.');
      return;
    }
    setCalling(kind);
    setMessage(null);
    try {
      setEmergency(await startEmergency(s.ctx, { launcher: d.launcher, locator: d.locator }, kind));
    } finally {
      setCalling(null);
    }
  };

  const doCheckOut = async (checkId: string) => {
    const d = safetyDevice();
    setCheckingOut(true);
    setMessage(null);
    const r = await checkOut(s.ctx, checkId, d ? { tracker: d.tracker, reminders: d.reminders } : {});
    setCheckingOut(false);
    if (!r.ok) setMessage(r.errors[0]?.message ?? 'Could not check out.');
  };

  const data = q.data;
  const open = data?.overview.open ?? null;
  const contacts = data?.overview.contacts ?? [];
  const supervisor = contacts.find((c) => c.kind === 'supervisor');

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Visit safety' }} />
      {q.error ? <Banner tone="error">{`Could not read visit safety on this device. ${q.error.message}`}</Banner> : null}
      {message ? <Banner tone="error">{message}</Banner> : null}

      <Section title="Emergency">
        <Card accent={colors.error}>
          <Text>
            Calls the number you choose and sends your location to your supervisor as soon as the phone has any connection.
          </Text>
          <View style={styles.buttons}>
            <Button
              kind="danger"
              icon="phone-alert"
              label="Call 911"
              hint="Opens the phone dialer with 911 and alerts your supervisor with your location"
              busy={calling === '911'}
              disabled={calling !== null}
              onPress={() => void call('911')}
              block
            />
            {supervisor ? (
              <Button
                kind="danger"
                icon="account-tie"
                label={supervisor.name ? `Call your supervisor, ${supervisor.name}` : 'Call your supervisor'}
                hint="Opens the phone dialer with your supervisor's work number and alerts them with your location"
                busy={calling === 'supervisor'}
                disabled={calling !== null}
                onPress={() => void call('supervisor')}
                block
              />
            ) : (
              <Text variant="small" muted>
                No work phone for your supervisor is on this device.
              </Text>
            )}
          </View>
        </Card>
        {emergency ? (
          <EmergencyBanner
            result={emergency}
            sent={emergency.ok ? (data?.overview.emergencies.find((e) => e.emergency.id === emergency.emergencyId)?.sent ?? false) : false}
          />
        ) : null}
      </Section>

      {params.reminder === '0' ? (
        <Banner tone="warning" title="Check-out reminder is off" action={<Button kind="quiet" label="Open Settings" onPress={() => void openAppSettings()} />}>
          Notifications are not allowed for CCWIS Field. Your supervisor is still alerted if you do not check out in time.
        </Banner>
      ) : null}

      <Section title="Visit in progress">
        {q.loading ? <LoadingState /> : null}
        {data && !open ? (
          <>
            <EmptyState icon="map-marker-check-outline" title="No visit in progress" compact>
              Check in when you arrive for a visit. Your supervisor is alerted if you do not check out in time.
            </EmptyState>
            <Button icon="map-marker-check-outline" label="Check in to a visit" onPress={() => router.push(routes.checkIn() as Href)} />
          </>
        ) : null}
        {open && data ? (
          <OpenVisit
            visit={open}
            tz={tz}
            tracking={data.tracking}
            busy={checkingOut}
            onCheckOut={() => void doCheckOut(open.check.id)}
            onDirections={
              open.check.caseKind && open.check.caseId
                ? () => router.push(routes.directions(open.check.caseKind!, open.check.caseId!) as Href)
                : undefined
            }
          />
        ) : null}
      </Section>

      {data && data.overview.recent.length > 0 ? (
        <Section title="Recent visits">
          <ListGroup>
            {data.overview.recent.map((v, i, all) => (
              <ListRow
                key={v.check.id}
                icon="map-marker-check-outline"
                title={[v.caseNumber, v.caseLabel].filter(Boolean).join(' · ') || 'Visit'}
                detail={[
                  `${formatDateTime(Date.parse(v.check.checkedInAt), tz)} to ${v.check.checkedOutAt ? formatTime(Date.parse(v.check.checkedOutAt), tz) : '—'}`,
                  v.send.checkOut === 'sent' && v.send.checkIn === 'sent'
                    ? 'Sent to CCWIS'
                    : v.send.checkIn === 'needs-attention' || v.send.checkOut === 'needs-attention'
                      ? 'Needs attention (see Sync)'
                      : 'Waiting to send',
                ]}
                last={i === all.length - 1}
              />
            ))}
          </ListGroup>
        </Section>
      ) : null}
    </Screen>
  );
}

function OpenVisit({
  visit,
  tz,
  tracking,
  busy,
  onCheckOut,
  onDirections,
}: {
  visit: VisitView;
  tz: string;
  tracking: boolean;
  busy: boolean;
  onCheckOut: () => void;
  onDirections?: () => void;
}) {
  const colors = useColors();
  const { check, status } = visit;
  const overdue = status.phase === 'overdue';
  const left = minutesLeftText(status.minutesLeft);
  return (
    <Card accent={overdue ? colors.error : status.phase === 'due-soon' ? colors.warning : colors.primary}>
      <View style={styles.head}>
        <Text variant="subheading" style={styles.flex}>
          {[visit.caseNumber, visit.caseLabel].filter(Boolean).join(' · ') || 'Visit'}
        </Text>
        <PhaseBadge phase={status.phase} />
      </View>
      {left ? (
        <Text variant="label" color={overdue ? colors.error : colors.text} accessibilityLiveRegion="polite">
          {left}
        </Text>
      ) : null}
      <KeyValue label="Checked in" value={formatDateTime(Date.parse(check.checkedInAt), tz)} />
      <KeyValue label="Expected end" value={formatDateTime(Date.parse(check.expectedEndAt), tz)} />
      <KeyValue
        label="Location"
        value={
          !check.locationConsent
            ? 'Not shared for this visit'
            : tracking
              ? `Shared with your supervisor until you check out${visit.pointsWaiting ? ` (${plural(visit.pointsWaiting, 'point')} waiting to send)` : ''}`
              : 'You agreed to share it, but location access is off'
        }
      />
      <View style={styles.badges}>
        <SendBadge label="Check-in" state={visit.send.checkIn} />
      </View>
      {overdue ? (
        <Banner tone="error">Your supervisor is alerted once CCWIS has your check-in and the expected end has passed. Check out as soon as you leave.</Banner>
      ) : (
        <Text variant="small" muted>
          {`You get a reminder ${durationText(SAFETY_PLACEHOLDERS.reminderLeadMinutes)} before the expected end.`}
        </Text>
      )}
      {check.locationConsent && !tracking ? (
        <Banner tone="warning" action={<Button kind="quiet" label="Open Settings" onPress={() => void openAppSettings()} />}>
          Location access is off for CCWIS Field, so your location is not being shared. Allow location in Settings to share it.
        </Banner>
      ) : null}
      <View style={styles.buttons}>
        <Button icon="logout-variant" label="Check out" busy={busy} onPress={onCheckOut} block />
        {onDirections ? <Button kind="secondary" icon="directions" label="Directions" onPress={onDirections} block /> : null}
      </View>
    </Card>
  );
}

function EmergencyBanner({ result, sent }: { result: EmergencyResult; sent: boolean }) {
  if (!result.ok) return <Banner tone="error">No work phone for your supervisor is on this device. Call 911 if you are in danger.</Banner>;
  const lines = [
    sent
      ? 'CCWIS has the emergency alert and notifies your supervisor.'
      : 'Emergency alert saved. It goes to your supervisor as soon as the phone has a connection.',
    result.locationQueued ? 'Your location goes with it.' : 'Your location was not available; the alert goes without it.',
    result.dialed ? null : 'The dialer did not open. Call from your phone now.',
  ].filter((l): l is string => !!l);
  return (
    <Banner tone={result.dialed ? 'warning' : 'error'} title="Emergency">
      {lines.join(' ')}
    </Banner>
  );
}

const styles = StyleSheet.create({
  buttons: { gap: space.sm, marginTop: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  flex: { flex: 1 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.xs },
});
