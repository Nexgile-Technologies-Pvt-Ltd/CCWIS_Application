import { useState } from 'react';
import { View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { milesBetween, milesText, WITHIN_MILES, type Point } from '@/core/domain/geo';
import { formatDate } from '@/core/util/time';
import { featureTasks } from '@/features/registry';
import { routes } from '@/features/routes';
import { useAppSession, useLiveQuery, useSyncStatus } from '@/runtime/SessionProvider';
import { hereOnce } from '@/platform/location';
import { myDay } from '@/services/briefcase';
import { CaseRow, DueLine, StatGrid, StatTile } from '@/screens/shell/parts';
import { plural } from '@/screens/format';
import { Badge, Banner, Button, EmptyState, ListGroup, ListRow, LoadingState, makeStyles, radius, Screen, Section, space, Text, useColors } from '@/ui';

/**
 * My Day (MOB-CASE-01, -02, -04): the worker's own figures, what is due across their cases
 * (face-to-face response timers, monthly visits with the day-20 alert, other due items), pending
 * work, and every case on the device with its offline copy. Reads the encrypted store: works offline.
 * MOB-GEO-02 (C19): what is due can be sorted and filtered by distance from where the worker is; the
 * position is read once when they ask, and stays on the phone.
 */
export default function MyDayScreen() {
  const colors = useColors();
  const styles = useStyles();
  const s = useAppSession();
  const router = useRouter();
  const status = useSyncStatus();
  const [refreshing, setRefreshing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [here, setHere] = useState<Point | null>(null);
  const [within, setWithin] = useState<number | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationNote, setLocationNote] = useState<string | null>(null);
  const q = useLiveQuery(
    async ({ ctx }) => {
      const [day, extra] = await Promise.all([myDay(ctx), featureTasks(ctx)]);
      return { day, extra, now: ctx.clock.now() };
    },
    ['case_record', 'contact', 'outbox', 'approval_item', 'assessment', 'safety_check', 'body_diagram'],
    [],
  );

  const refresh = async () => {
    setRefreshing(true);
    setNote(null);
    await s.engine.syncNow('manual');
    setRefreshing(false);
    if (s.engine.getStatus().reachability !== 'online') setNote('CCWIS is not reachable. You are seeing the copy on this device.');
  };

  const go = (href: string) => router.push(href as Href);
  const nearest = async () => {
    setLocating(true);
    setLocationNote(null);
    const at = await hereOnce();
    setLocating(false);
    if (at) setHere(at);
    else setLocationNote('Allow location for CCWIS Field to sort by distance. Your position stays on this phone.');
  };
  const data = q.data;
  const tz = s.ctx.timeZone;
  const f = data?.day.figures;
  const overdue = data?.day.due.filter((item) => item.overdue).length ?? 0;
  // MOB-GEO-02: nearest first, within the distance chosen; a task with no known home goes last.
  const measured = (data?.day.due ?? []).map((item) => ({
    item,
    miles: here && item.home ? milesBetween(here, item.home) : null,
  }));
  const shown = here
    ? measured
        .filter((x) => within === null || (x.miles !== null && x.miles <= within))
        .sort((a, b) => (a.miles ?? Infinity) - (b.miles ?? Infinity))
    : measured;

  return (
    <Screen scrollKey={data ? 'tab:my-day' : undefined} refreshing={refreshing} onRefresh={() => void refresh()}>
        <View style={styles.head}>
          <View style={styles.heading}>
            <Text variant="title" color={colors.onBrand}>My Day</Text>
            <Text variant="small" color={colors.onBrandMuted}>{`${s.account.displayName} · ${formatDate(data?.now ?? s.clock.now(), tz)}`}</Text>
          </View>
          <View style={styles.headActions}>
            <Button kind="on-brand" icon="map-outline" label="Map" iconOnly onPress={() => go(routes.map())} />
            <Button kind="on-brand" icon="magnify" label="Search" iconOnly onPress={() => go(routes.search())} />
          </View>
        </View>
        {note ? <Banner tone="warning">{note}</Banner> : null}
        {q.error ? <Banner tone="error">{`Could not read the cases on this device. ${q.error.message}`}</Banner> : null}
        {q.loading ? <LoadingState /> : null}

        {f ? (
          <Section title="My figures">
            <StatGrid>
              <StatTile label="Open cases" value={f.openCases} icon="briefcase-outline" summary />
              <StatTile
                label="Monthly visits due"
                icon="calendar-account-outline"
                value={f.visitsDue}
                detail={f.visitsOverdue ? `${f.visitsOverdue} past day 20` : undefined}
                tone={f.visitsOverdue ? 'warning' : undefined}
              />
              <StatTile
                label="Response timers"
                icon="timer-outline"
                value={f.responseOpen}
                detail={f.responseOverdue ? `${f.responseOverdue} overdue` : undefined}
                tone={f.responseOverdue ? 'error' : undefined}
              />
              <StatTile label="Awaiting my approval" value={f.approvalsWaiting} icon="clipboard-check-outline" />
              <StatTile
                label="Waiting to send"
                icon="cloud-upload-outline"
                value={f.unsent - f.needsAttention}
                detail={f.needsAttention ? `${f.needsAttention} need attention` : undefined}
                tone={f.needsAttention ? 'error' : undefined}
              />
            </StatGrid>
          </Section>
        ) : null}

        {data ? (
          <Section
            title={data.day.due.length ? `Due (${data.day.due.length})` : 'Due'}
            action={overdue ? <Badge label={`${overdue} overdue`} tone="error" /> : undefined}
          >
            {data.day.due.length > 1 ? (
              <View style={styles.order} accessibilityRole="radiogroup" accessibilityLabel="Order of what is due">
                <Button
                  kind={here ? 'secondary' : 'primary'}
                  icon="calendar-clock"
                  label="Soonest due"
                  style={styles.orderButton}
                  accessibilityState={{ selected: !here }}
                  onPress={() => {
                    setHere(null);
                    setWithin(null);
                  }}
                />
                <Button
                  kind={here ? 'primary' : 'secondary'}
                  icon="crosshairs-gps"
                  label="Nearest first"
                  busy={locating}
                  style={styles.orderButton}
                  accessibilityState={{ selected: !!here }}
                  onPress={() => void nearest()}
                />
              </View>
            ) : null}
            {here ? (
              <View style={styles.order} accessibilityRole="radiogroup" accessibilityLabel="Distance">
                {[null, ...WITHIN_MILES].map((m) => (
                  <Button
                    key={m ?? 'any'}
                    kind={within === m ? 'primary' : 'secondary'}
                    label={m === null ? 'Any distance' : `Within ${m} mi`}
                    style={styles.withinButton}
                    accessibilityState={{ selected: within === m }}
                    onPress={() => setWithin(m)}
                  />
                ))}
              </View>
            ) : null}
            {locationNote ? <Banner tone="warning">{locationNote}</Banner> : null}
            {data.day.due.length === 0 ? (
              <EmptyState icon="calendar-check-outline" title="Nothing is due on your cases" compact />
            ) : shown.length === 0 ? (
              <EmptyState icon="map-marker-distance" title={`Nothing due within ${within} mi`} compact />
            ) : (
              shown.map(({ item: d, miles }) => (
                <DueLine
                  key={d.key}
                  item={d}
                  now={data.now}
                  timeZone={tz}
                  distance={here ? (miles !== null ? `${milesText(miles)} away` : 'Distance unknown') : null}
                  onPress={() => go(routes.case(d.caseKind, d.caseId))}
                />
              ))
            )}
          </Section>
        ) : null}

        {data && (data.day.tasks.length > 0 || data.extra.length > 0) ? (
          <Section title="Pending work">
            <ListGroup>
              {[...data.day.tasks.map((t) => ({ ...t, urgent: t.label.includes('attention') })), ...data.extra].map((t, i, all) => (
                <ListRow
                  key={t.key}
                  icon={t.urgent ? 'alert-circle-outline' : 'file-document-edit-outline'}
                  title={t.label}
                  detail={t.detail}
                  onPress={() => go(t.href)}
                  last={i === all.length - 1}
                />
              ))}
            </ListGroup>
          </Section>
        ) : null}

        {data ? (
          <Section title={`My cases (${data.day.cases.length})`}>
            {data.day.cases.length === 0 ? (
              <EmptyState icon="briefcase-outline" title="No cases on this device yet">
                {status?.reachability === 'online'
                  ? 'Your assigned open cases load here automatically.'
                  : 'Your assigned open cases load here the next time CCWIS is reachable.'}
              </EmptyState>
            ) : (
              data.day.cases.map((c) => (
                <CaseRow key={`${c.kind}:${c.id}`} c={c} now={data.now} timeZone={tz} onPress={() => go(routes.case(c.kind, c.id))} />
              ))
            )}
            {data.day.cases.some((c) => c.removalPending) ? (
              <Text variant="small" muted>
                {`${plural(data.day.cases.filter((c) => c.removalPending).length, 'case')} will leave this device once its work is sent.`}
              </Text>
            ) : null}
          </Section>
        ) : null}
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md, backgroundColor: colors.brand, borderRadius: radius.xl, padding: space.lg },
  heading: { flexGrow: 1, flexBasis: 128, maxWidth: '100%', gap: space.xs },
  headActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, maxWidth: '100%' },
  order: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  orderButton: { flexGrow: 1, flexBasis: '45%' },
  withinButton: { flexGrow: 1, flexBasis: '22%' },
}));
