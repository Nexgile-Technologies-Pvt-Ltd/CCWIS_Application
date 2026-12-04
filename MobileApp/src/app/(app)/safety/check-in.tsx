import { useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import type { CaseKind } from '@/core/api/types';
import { formatTime } from '@/core/util/time';
import { routes } from '@/features/routes';
import { checkIn, checkInCases, safetyDevice, safetyRepo, SAFETY_PLACEHOLDERS, validateExpectedMinutes } from '@/features/safety';
import { useAppSession, useLiveQuery } from '@/runtime/SessionProvider';
import { durationText } from '@/screens/safety/parts';
import { Banner, Button, Card, EmptyState, Field, FormSection, Icon, KeyValue, ListGroup, ListRow, LoadingState, makeStyles, radius, Screen, Section, space, Text, Toggle, useColors } from '@/ui';

/** Quick choices for the expected length; the worker can type any whole number of minutes. */
const QUICK_MINUTES = [30, 60, 90, 120] as const;

const asKind = (v: string | undefined): CaseKind | null => (v === 'cps' || v === 'service' ? v : null);

/**
 * Check in to a visit (MOB-SAFE-01, -03): the case, how long the visit will take, and whether the
 * worker shares their location with their supervisor until check-out. Saved on the device at once;
 * works with no connection.
 */
export default function CheckInScreen() {
  const colors = useColors();
  const styles = useStyles();
  const s = useAppSession();
  const router = useRouter();
  const params = useLocalSearchParams<{ kind?: string; caseId?: string }>();
  const [picked, setPicked] = useState<{ kind: CaseKind; id: string } | null>(null);
  const kind = picked?.kind ?? asKind(params.kind);
  const caseId = picked?.id ?? params.caseId ?? null;

  const q = useLiveQuery(
    async ({ ctx }) => ({ cases: await checkInCases(ctx.db), open: await safetyRepo.openCheck(ctx.db) }),
    ['case_record', 'safety_check'],
    [],
  );
  const [minutesText, setMinutesText] = useState('60');
  const [share, setShare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const minutes = Number(minutesText.trim());
  const minutesError = minutesText.trim() === '' ? null : validateExpectedMinutes(minutes)?.message ?? null;
  const selected = q.data?.cases.find((c) => c.kind === kind && c.id === caseId) ?? null;
  const endAt = !minutesError && minutesText.trim() !== '' ? s.clock.now() + minutes * 60_000 : null;

  const submit = async () => {
    if (!kind || !caseId) return;
    const invalid = validateExpectedMinutes(minutes);
    if (invalid) {
      setError(invalid.message);
      return;
    }
    const d = safetyDevice();
    setBusy(true);
    setError(null);
    const r = await checkIn(
      s.ctx,
      { caseKind: kind, caseId, expectedMinutes: minutes, shareLocation: share },
      d ? { reminders: d.reminders, tracker: d.tracker } : {},
    );
    setBusy(false);
    if (!r.ok) {
      setError(r.errors.map((e) => e.message).join(' '));
      return;
    }
    router.replace(`${routes.safety()}${r.reminderId ? '' : '?reminder=0'}` as Href);
  };

  if (q.data?.open) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Check in' }} />
        <Banner tone="warning" title="A visit is in progress">
          Check out of your current visit first.
        </Banner>
        <Button label="Go to visit safety" onPress={() => router.replace(routes.safety() as Href)} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Check in' }} />
      {q.error ? <Banner tone="error">{`Could not read the cases on this device. ${q.error.message}`}</Banner> : null}

      {q.loading ? <LoadingState /> : !selected ? (
        <Section title="Which case are you visiting?">
          {q.data && q.data.cases.length === 0 ? (
            <EmptyState icon="briefcase-outline" title="No cases on this device">
              Cases assigned to you load at the next sync.
            </EmptyState>
          ) : (
            <ListGroup>
              {(q.data?.cases ?? []).map((c, i, all) => (
                <ListRow
                  key={`${c.kind}:${c.id}`}
                  title={`${c.caseNumber} · ${c.caseLabel}`}
                  detail={c.address ?? 'No visit address on file'}
                  onPress={() => setPicked({ kind: c.kind, id: c.id })}
                  last={i === all.length - 1}
                />
              ))}
            </ListGroup>
          )}
        </Section>
      ) : (
        <>
          <Card>
            <Text variant="subheading">{`${selected.caseNumber} · ${selected.caseLabel}`}</Text>
            <KeyValue label="Visit address" value={selected.address} />
            {!params.caseId ? <Button kind="quiet" label="Choose another case" onPress={() => setPicked(null)} /> : null}
          </Card>

          <FormSection title="How long will the visit take?">
            <View style={styles.chips}>
              {QUICK_MINUTES.map((m) => (
                <Button
                  key={m}
                  kind={minutesText === String(m) ? 'primary' : 'secondary'}
                  label={durationText(m)}
                  style={styles.durationButton}
                  accessibilityState={{ selected: minutesText === String(m) }}
                  onPress={() => setMinutesText(String(m))}
                />
              ))}
            </View>
            <Field
              label="Expected length in minutes"
              hint={`Whole minutes, 1 to ${SAFETY_PLACEHOLDERS.maxExpectedMinutes.toLocaleString('en-US')}.`}
              keyboardType="number-pad"
              value={minutesText}
              onChangeText={setMinutesText}
              error={minutesError}
              required
            />
            {endAt ? (
              <View style={styles.endTime}>
                <Icon name="clock-outline" color={colors.primary} size={20} />
                <Text variant="label" color={colors.primaryDark} style={styles.flex}>{`Expected end: ${formatTime(endAt, s.ctx.timeZone)}`}</Text>
              </View>
            ) : null}
          </FormSection>

          <FormSection title="Location">
            <Toggle
              label="Share my location with my supervisor during this visit"
              detail="Only from check-in until you check out. Your supervisor can see where you are while the visit is in progress. Check-in works without it."
              value={share}
              onChange={setShare}
            />
          </FormSection>

          <Text variant="small" muted>
            {`You get a reminder ${durationText(SAFETY_PLACEHOLDERS.reminderLeadMinutes)} before the expected end. If you have not checked out when it passes, your supervisor is alerted as soon as the phone has a connection.`}
          </Text>
          {error ? <Banner tone="error">{error}</Banner> : null}
          <Button icon="map-marker-check-outline" label="Check in" busy={busy} disabled={!!minutesError || minutesText.trim() === ''} onPress={() => void submit()} block />
        </>
      )}
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  durationButton: { flexBasis: '45%', flexGrow: 1 },
  endTime: { flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: colors.infoLight, borderRadius: radius.md, padding: space.md },
  flex: { flex: 1 },
}));
