import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Stack, useRouter, type Href } from 'expo-router';
import { relative } from '@/core/util/time';
import { listAlerts, markAllAlertsRead, type Alert } from '@/features/notifications';
import { routes } from '@/features/routes';
import { useAppSession, useLiveQuery } from '@/runtime/SessionProvider';
import { dateTimeText, plural } from '@/screens/format';
import { Badge, Banner, Button, EmptyState, Icon, ListGroup, LoadingState, makeStyles, Screen, Section, space, Text, useColors } from '@/ui';

/**
 * Alerts (MOB-NOTE-01): the worker's CCWIS notifications as of the last sync, newest first, with
 * what is unread. Opening one marks it read on this device.
 */
export default function AlertsScreen() {
  const s = useAppSession();
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const q = useLiveQuery(async ({ ctx }) => ({ alerts: await listAlerts(ctx.db), now: ctx.clock.now() }), ['notification'], []);

  const refresh = async () => {
    setRefreshing(true);
    setNote(null);
    await s.engine.syncNow('manual');
    setRefreshing(false);
    if (s.engine.getStatus().reachability !== 'online') setNote('CCWIS is not reachable. These are the alerts from the last sync.');
  };

  const alerts = q.data?.alerts ?? [];
  const unread = alerts.filter((a) => !a.read).length;

  return (
    <Screen scrollKey={q.data ? 'alerts' : undefined} refreshing={refreshing} onRefresh={() => void refresh()}>
      <Stack.Screen options={{ title: 'Alerts' }} />
      {note ? <Banner tone="warning">{note}</Banner> : null}
      {q.error ? <Banner tone="error">{`Could not read the alerts on this device. ${q.error.message}`}</Banner> : null}
      {q.loading ? <LoadingState /> : null}
      {q.data && alerts.length === 0 ? (
        <EmptyState icon="bell-outline" title="No alerts">
          Alerts from CCWIS appear here each time the app syncs.
        </EmptyState>
      ) : null}
      {alerts.length > 0 ? (
        <Section
          title={unread ? `${plural(unread, 'unread alert')}` : 'All read'}
          action={unread ? <Button kind="quiet" icon="email-open-outline" label="Mark all read" onPress={() => void markAllAlertsRead(s.ctx)} /> : undefined}
        >
          <ListGroup>
            {alerts.map((a, i) => (
              <AlertRow
                key={a.id}
                alert={a}
                now={q.data!.now}
                timeZone={s.ctx.timeZone}
                last={i === alerts.length - 1}
                onPress={() => router.push(routes.alert(a.id) as Href)}
              />
            ))}
          </ListGroup>
        </Section>
      ) : null}
    </Screen>
  );
}

function AlertRow({ alert, now, timeZone, last, onPress }: { alert: Alert; now: number; timeZone: string; last: boolean; onPress: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  const urgent = alert.priority === 'urgent';
  const when = `${relative(Date.parse(alert.receivedAt), now)} (${dateTimeText(alert.receivedAt, timeZone)})`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[alert.read ? null : 'Unread', urgent ? 'Urgent' : null, alert.subject, alert.typeLabel, alert.recordLabel, `received ${when}`]
        .filter(Boolean)
        .join(', ')}
      onPress={onPress}
      style={({ pressed }) => [styles.row, !last ? styles.divider : null, !alert.read && styles.unread, pressed ? styles.pressed : null]}
    >
      <View style={[styles.dot, { backgroundColor: alert.read ? 'transparent' : colors.primary }]} />
      <View style={styles.body}>
        <Text variant="label" weight={alert.read ? '400' : '700'}>
          {alert.subject}
        </Text>
        <Text variant="small" muted>
          {[alert.typeLabel, alert.recordLabel].filter(Boolean).join(' · ')}
        </Text>
        <Text variant="caption" muted>
          {when}
        </Text>
        <View style={styles.badges}>
          {!alert.read ? <Badge label="New" tone="info" /> : null}
          {urgent ? <Badge label="Urgent" tone="error" icon="alert-circle-outline" /> : alert.priority === 'high' ? <Badge label="High priority" tone="warning" /> : null}
        </View>
      </View>
      <Icon name="chevron-right" color={colors.textMuted} />
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  unread: { backgroundColor: colors.surfaceMuted },
  pressed: { backgroundColor: colors.primaryLight },
  dot: { width: 10, height: 10, borderRadius: 5 },
  body: { flex: 1, gap: space.xxs },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
}));
