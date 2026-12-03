import { useRouter, type Href } from 'expo-router';
import { routes } from '@/features/routes';
import { useLiveQuery, useSyncStatus } from '@/runtime/SessionProvider';
import { dateTimeText } from '@/screens/format';
import { Badge, Banner, EmptyState, ListGroup, ListRow, Screen, Text } from '@/ui';
import { APPROVAL_MESSAGES, canDecideApprovals, listInbox, type InboxItem } from '../approvals/service';

export function urgencyBadge(item: InboxItem): { label: string; tone: 'error' | 'warning' } | null {
  if (item.overdue) return { label: 'Overdue', tone: 'error' };
  if (item.within) return { label: `Decide within ${item.within.hours} hours`, tone: 'warning' };
  return null;
}

/** MOB-APPR-01: the supervisor's approval inbox, urgent first; readable offline. */
export function ApprovalsScreen() {
  const router = useRouter();
  const status = useSyncStatus();
  const q = useLiveQuery(async ({ ctx }) => ({ items: await listInbox(ctx), permitted: await canDecideApprovals(ctx), tz: ctx.timeZone }), ['approval_item'], []);
  const data = q.data;
  if (!data) return <Screen><Text muted>Loading…</Text></Screen>;
  const online = status?.reachability === 'online';
  return (
    <Screen>
      <Text variant="title">Approvals</Text>
      {!online ? <Banner tone="info">{APPROVAL_MESSAGES.offline}</Banner> : null}
      {!data.permitted && data.items.length === 0 ? (
        <EmptyState icon="account-check-outline" title="No approvals">
          Items that wait for your decision appear here.
        </EmptyState>
      ) : data.items.length === 0 ? (
        <EmptyState icon="check-all" title="Nothing is waiting for your decision" />
      ) : (
        <ListGroup>
          {data.items.map((item, i) => {
            const u = urgencyBadge(item);
            return (
              <ListRow
                key={item.id}
                icon={u ? 'alert-circle-outline' : 'clipboard-check-outline'}
                title={item.title}
                detail={[
                  item.summary,
                  item.within?.reason ?? null,
                  `${item.submittedByName ? `From ${item.submittedByName}, ` : ''}${dateTimeText(item.submittedAt, data.tz)}`,
                  item.decideBy ? `Decide by ${dateTimeText(item.decideBy, data.tz)}` : null,
                ]}
                trailing={u ? <Badge label={u.label} tone={u.tone} /> : undefined}
                onPress={() => router.push(routes.approval(item.id) as Href)}
                last={i === data.items.length - 1}
              />
            );
          })}
        </ListGroup>
      )}
    </Screen>
  );
}
