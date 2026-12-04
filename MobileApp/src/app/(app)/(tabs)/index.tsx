import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { formatDate } from '@/core/util/time';
import { featureTasks } from '@/features/registry';
import { routes } from '@/features/routes';
import { useAppSession, useLiveQuery, useSyncStatus } from '@/runtime/SessionProvider';
import { myDay } from '@/services/briefcase';
import { CaseRow, DueLine, StatGrid, StatTile } from '@/screens/shell/parts';
import { plural } from '@/screens/format';
import { Badge, Banner, Button, EmptyState, ListGroup, ListRow, Screen, Section, space, Text } from '@/ui';

/**
 * My Day (MOB-CASE-01, -02, -04): the worker's own figures, what is due across their cases
 * (face-to-face response timers, monthly visits with the day-20 alert, other due items), pending
 * work, and every case on the device with its offline copy. Reads the encrypted store: works offline.
 */
export default function MyDayScreen() {
  const s = useAppSession();
  const router = useRouter();
  const status = useSyncStatus();
  const [refreshing, setRefreshing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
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
  const data = q.data;
  const tz = s.ctx.timeZone;
  const f = data?.day.figures;
  const overdue = data?.day.due.filter((item) => item.overdue).length ?? 0;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void refresh()}>
        <View style={styles.head}>
          <View style={styles.flex}>
            <Text variant="title">My Day</Text>
            <Text muted>{`${s.account.displayName} · ${formatDate(data?.now ?? s.clock.now(), tz)}`}</Text>
          </View>
          <Button kind="secondary" icon="magnify" label="Search" onPress={() => go(routes.search())} />
        </View>
        {note ? <Banner tone="warning">{note}</Banner> : null}
        {q.error ? <Banner tone="error">{`Could not read the cases on this device. ${q.error.message}`}</Banner> : null}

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
                value={f.unsent}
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
            {data.day.due.length === 0 ? (
              <EmptyState icon="calendar-check-outline" title="Nothing is due on your cases" compact />
            ) : (
              data.day.due.map((d) => (
                <DueLine
                  key={d.key}
                  item={d}
                  now={data.now}
                  timeZone={tz}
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

const styles = StyleSheet.create({
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md },
  flex: { flexGrow: 1, flexBasis: 164 },
});
