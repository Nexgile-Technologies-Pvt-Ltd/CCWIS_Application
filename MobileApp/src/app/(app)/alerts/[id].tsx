import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import * as brief from '@/core/db/repos/briefcase';
import { alertTarget, assignmentDetails, listAlerts, markAlertRead } from '@/features/notifications';
import { routes } from '@/features/routes';
import { useAppSession, useLiveQuery } from '@/runtime/SessionProvider';
import { dateTimeText, dueText } from '@/screens/format';
import { Badge, Banner, Button, Card, EmptyState, KeyValue, LoadingState, Screen, Section, space, Text, useColors } from '@/ui';

/**
 * One alert (MOB-NOTE-01..03). For a case on the device it shows what MA6 asks for a new assignment:
 * the response time, the call (report) number, the location and the report type (shown as the case
 * pathway), with links to the case and to directions. Opening it marks it read on this device.
 */
export default function AlertScreen() {
  const colors = useColors();
  const s = useAppSession();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useLiveQuery(
    async ({ db, ctx }) => {
      const alert = (await listAlerts(db)).find((a) => a.id === id) ?? null;
      if (!alert) return { alert: null, target: null, details: null, now: ctx.clock.now() };
      const target = await alertTarget(db, alert);
      const c = target.kind === 'case' && target.onDevice ? await brief.getCase(db, target.caseKind, target.caseId) : null;
      return { alert, target, details: c ? assignmentDetails(c.data) : null, now: ctx.clock.now() };
    },
    ['notification', 'case_record', 'person'],
    [id],
  );

  const alert = q.data?.alert ?? null;
  const unread = alert ? !alert.read : false;
  useEffect(() => {
    if (unread && id) void markAlertRead(s.ctx, id);
  }, [unread, id, s.ctx]);

  const tz = s.ctx.timeZone;
  const go = (href: string) => router.push(href as Href);

  if (q.data && !alert) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Alert' }} />
        <EmptyState icon="bell-off-outline" title="This alert is no longer on this device">
          CCWIS may have cleared it. The list shows the alerts from the last sync.
        </EmptyState>
        <Button label="Back to alerts" onPress={() => router.replace(routes.alerts() as Href)} />
      </Screen>
    );
  }
  if (!alert || !q.data) return <Screen>{q.error ? <Banner tone="error">{q.error.message}</Banner> : <LoadingState />}</Screen>;

  const { target, details, now } = q.data;
  const timer = details?.responseTimer ?? null;
  const timerDue = timer ? dueText(timer.dueAt, now, tz) : null;

  return (
    <Screen scrollKey={`alert:${id}`}>
      <Stack.Screen options={{ title: alert.typeLabel || 'Alert' }} />
      <Card accent={alert.priority === 'urgent' ? colors.error : alert.priority === 'high' ? colors.warning : undefined}>
        <Text variant="heading">{alert.subject}</Text>
        <View style={styles.badges}>
          {alert.typeLabel ? <Badge label={alert.typeLabel} /> : null}
          {alert.priority === 'urgent' ? <Badge label="Urgent" tone="error" icon="alert-circle-outline" /> : null}
          {alert.priority === 'high' ? <Badge label="High priority" tone="warning" /> : null}
        </View>
        {alert.body ? <Text>{alert.body}</Text> : null}
        <KeyValue label="Received" value={dateTimeText(alert.receivedAt, tz)} />
        {alert.source ? <KeyValue label="From" value={alert.source} /> : null}
        {alert.dueAt ? <KeyValue label="Due" value={dateTimeText(alert.dueAt, tz)} /> : null}
        {alert.recordLabel ? <KeyValue label="Record" value={alert.recordLabel} /> : null}
      </Card>

      {details && target?.kind === 'case' ? (
        <Section title={`${details.caseNumber} · ${details.caseLabel}`}>
          <Card accent={timer?.overdue ? colors.error : undefined}>
            <KeyValue
              label="Response time"
              value={timer && timerDue ? `${timer.label}: ${timerDue.exact} (${timerDue.short})${timer.overdue ? ', overdue' : ''}` : 'No response timer'}
            />
            <KeyValue label="Call number" value={details.callNumber} />
            <KeyValue label="Location" value={details.location} />
            <KeyValue label="Report type" value={details.pathway} />
          </Card>
          <View style={styles.buttons}>
            <Button icon="briefcase-outline" label="Open case" onPress={() => go(routes.case(target.caseKind, target.caseId))} block />
            {details.location ? (
              <Button kind="secondary" icon="directions" label="Directions" onPress={() => go(routes.directions(target.caseKind, target.caseId))} block />
            ) : null}
          </View>
        </Section>
      ) : null}

      {target?.kind === 'case' && !target.onDevice ? (
        <Banner tone="info">This case is not on this device yet. If it is assigned to you, it loads at the next sync.</Banner>
      ) : null}
      {target?.kind === 'person' ? (
        target.onDevice ? (
          <Button kind="secondary" icon="account-outline" label="Open person" onPress={() => go(routes.person(target.personId))} block />
        ) : (
          <Banner tone="info">This person is not on this device.</Banner>
        )
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  buttons: { gap: space.sm },
});
