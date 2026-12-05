import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { formatDateTime } from '@/core/util/time';
import { featureUnsent } from '@/features/registry';
import { routes } from '@/features/routes';
import { useAppSession, useLiveQuery, useSessionController, useSessionState, useSyncStatus } from '@/runtime/SessionProvider';
import { prepareConflict } from '@/services/contacts';
import { listItems, openConflicts, sendHeldNow, type SyncItemView } from '@/services/sync-center';
import { barColours, barView } from '@/screens/shell/bar-view';
import { agoText, plural } from '@/screens/format';
import { Badge, Banner, Button, Card, EmptyState, Icon, KeyValue, ListGroup, ListRow, LoadingState, makeStyles, radius, Screen, Section, space, Text, Toggle, type Tone, useColors } from '@/ui';

const TONE: Record<SyncItemView['state'], Tone> = { queued: 'info', sending: 'info', applied: 'success', attention: 'error', superseded: 'neutral' };

/**
 * The sync center (MOB-SYNC-01..06; Project Documentation §8.1, §8.7): the state, "Sync now",
 * low-bandwidth mode, conflicts to settle, and every item sent with its outcome: waiting, sending,
 * in CCWIS with its CCWIS ID, or needs attention with the reason and the fix.
 */
export default function SyncCenterScreen() {
  const colors = useColors();
  const styles = useStyles();
  const s = useAppSession();
  const session = useSessionController();
  const state = useSessionState();
  const status = useSyncStatus();
  const router = useRouter();
  const [showAudit, setShowAudit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: Tone; text: string } | null>(null);
  const lowBandwidth = status?.lowBandwidth ?? false;
  const q = useLiveQuery(
    async ({ ctx, db }) => ({
      items: await listItems(ctx, { lowBandwidth, includeAudit: showAudit }),
      conflicts: await openConflicts(ctx),
      files: await featureUnsent(db),
    }),
    ['outbox', 'conflict', 'attachment', 'contact'],
    [lowBandwidth, showAudit],
  );
  const v = barView(status, state.needsSignIn);
  const bar = barColours(v.look, colors);
  const tz = s.ctx.timeZone;
  const now = s.clock.now();
  const items = q.data?.items ?? [];
  const attention = items.filter((i) => i.state === 'attention');
  const waiting = items.filter((i) => i.state === 'queued' || i.state === 'sending');
  const done = items.filter((i) => i.state === 'applied').slice(0, 50);

  const syncNow = async () => {
    setBusy(true);
    setMessage(null);
    await s.engine.syncNow('manual');
    setBusy(false);
    const st = s.engine.getStatus();
    if (st.reachability !== 'online') setMessage({ tone: 'warning', text: 'Saved on this device. It will send when CCWIS is reachable.' });
  };

  const choose = async (item: SyncItemView) => {
    if (!item.recordId) return;
    const k = await prepareConflict(s.ctx, item.recordId);
    if (!k) return setMessage({ tone: 'error', text: 'This conflict could not be opened. Your work is safe on this device.' });
    if (k.state === 'resolved') return setMessage({ tone: 'success', text: 'Only your own changes differed, so they were applied to the CCWIS version and are sending again.' });
    router.push(routes.conflict(k.id) as Href);
  };

  const open = (item: SyncItemView) => {
    if ((item.type === 'file.attach' || item.type === 'file.complete') && item.recordId) router.push(routes.attachment(item.recordId) as Href);
    else if (item.type.startsWith('contact.') && item.recordId) router.push(routes.visit(item.recordId) as Href);
    else if (item.caseKind && item.caseId) router.push(routes.case(item.caseKind === 'cps' ? 'cps' : 'service', item.caseId) as Href);
  };

  const row = (i: SyncItemView, idx: number, all: SyncItemView[]) => (
    <View key={i.commandId} style={[styles.item, idx < all.length - 1 ? styles.divider : null]}>
      <View style={styles.itemHead}>
        <Text variant="label" style={styles.flex}>
          {i.label}
        </Text>
        <Badge label={i.held ? 'Held (low bandwidth)' : i.stateLabel} tone={i.held ? 'warning' : TONE[i.state]} />
      </View>
      {i.caseText ? (
        <Text variant="small" muted>
          {i.caseText}
        </Text>
      ) : null}
      <Text variant="caption" muted>
        {`Saved ${formatDateTime(Date.parse(i.capturedAt), tz)}${i.ccwisId ? ` · CCWIS ID ${i.ccwisId}` : ''}${i.attempts > 0 && i.state !== 'applied' ? ` · ${plural(i.attempts, 'attempt')}` : ''}`}
      </Text>
      {i.message ? (
        <Text variant="small" color={i.state === 'attention' ? colors.error : colors.text}>
          {i.message}
        </Text>
      ) : null}
      {i.details.map((d, k) => (
        <Text key={k} variant="small" color={colors.error}>
          {d.field ? `${d.field}: ${d.message}` : d.message}
        </Text>
      ))}
      {i.reference ? (
        <Text variant="caption" muted selectable>
          {`Reference for support: ${i.reference}`}
        </Text>
      ) : null}
      <View style={styles.actions}>
        {i.conflict ? (
          <Button kind="primary" label="Choose a version" onPress={() => void choose(i)} />
        ) : null}
        {i.state === 'attention' && (i.type.startsWith('contact.') || i.caseId) ? (
          <Button
            kind={i.conflict ? 'secondary' : 'primary'}
            icon="arrow-right"
            label="Open"
            style={styles.openAction}
            onPress={() => open(i)}
          />
        ) : null}
        {i.held ? <Button kind="secondary" label="Send now" onPress={() => void sendHeldNow(s.ctx, [i.commandId])} /> : null}
      </View>
    </View>
  );

  return (
    <Screen scrollKey={q.data ? 'tab:sync' : undefined} refreshing={busy} onRefresh={() => void syncNow()}>
      <Card accent={v.look === 'attention' ? colors.error : undefined} style={styles.summary}>
        <View style={styles.summaryHead}>
          <View style={[styles.statusIcon, { backgroundColor: bar.bg }]}><Icon name={v.icon} color={bar.fg} /></View>
          <Text variant="heading" style={styles.flex}>
            {v.label}
          </Text>
        </View>
        <KeyValue label="Waiting to send" value={String((status?.counts.queued ?? 0) + (status?.counts.sending ?? 0))} />
        {q.data?.files ? <KeyValue label="Files not sent" value={String(q.data.files)} /> : null}
        <KeyValue label="Last sync" value={status?.lastSyncAt ? `${agoText(status.lastSyncAt, now)} (${formatDateTime(Date.parse(status.lastSyncAt), tz)})` : 'Not yet'} />
        {status?.nextAttemptAt && status.reachability !== 'online' ? (
          <KeyValue label="Next try" value={formatDateTime(Date.parse(status.nextAttemptAt), tz)} />
        ) : null}
        {status?.counts.oldestUnsentAt ? <KeyValue label="Oldest unsent" value={formatDateTime(Date.parse(status.counts.oldestUnsentAt), tz)} /> : null}
        <Button label={busy ? 'Syncing…' : 'Sync now'} icon="sync" busy={busy} block onPress={() => void syncNow()} />
        {v.action === 'sign-in' ? <Button kind="secondary" label="Sign in" icon="login" block onPress={() => void session.signIn()} /> : null}
      </Card>
      {message ? <Banner tone={message.tone}>{message.text}</Banner> : null}
      {status?.clockWarning ? (
        <Banner tone="warning" title="Check the device clock">
          {`This device's clock is ${Math.round(Math.abs(status.clockOffsetMs) / 60000)} minutes ${status.clockOffsetMs > 0 ? 'behind' : 'ahead of'} CCWIS. Your notes use CCWIS time.`}
        </Banner>
      ) : null}

      <Card>
        <Toggle
          label="Low-bandwidth mode"
          detail={
            status?.autoLowBandwidth
              ? `On automatically: the connection measured ${status.measuredKbps ?? '?'} kbps. Text sends first; photos and files wait.`
              : 'Text sends first; photos, video and files wait until you turn this off or send them.'
          }
          value={lowBandwidth}
          onChange={(on) => void s.engine.setLowBandwidth(on)}
        />
        {status && status.counts.held > 0 ? (
          <Button kind="secondary" label={`Send ${plural(status.counts.held, 'held file')} now`} onPress={() => void sendHeldNow(s.ctx, 'all-media')} />
        ) : null}
      </Card>

      {q.data && q.data.conflicts.length > 0 ? (
        <Section title={`Choose a version (${q.data.conflicts.length})`}>
          <ListGroup>
            {q.data.conflicts.map((k, i, all) => (
              <ListRow
                key={k.id}
                icon="call-split"
                title="Visit note changed in CCWIS and on this device"
                detail={plural(k.fields.length, 'field')}
                onPress={() => router.push(routes.conflict(k.id) as Href)}
                last={i === all.length - 1}
              />
            ))}
          </ListGroup>
        </Section>
      ) : null}

      {q.loading ? <LoadingState /> : (
        <>
          <Section title={`Needs attention (${attention.length})`}>
            {attention.length === 0 ? (
              <EmptyState icon="check-circle-outline" title="Nothing needs your attention." compact />
            ) : (
              <Card style={styles.list}>{attention.map(row)}</Card>
            )}
          </Section>

          <Section title={`Waiting to send (${waiting.length})`}>
            {waiting.length === 0 ? <EmptyState icon="tray-arrow-up" title="Everything has been sent." compact /> : <Card style={styles.list}>{waiting.map(row)}</Card>}
          </Section>

          <Section title="Sent to CCWIS">
            {done.length === 0 ? <EmptyState icon="cloud-check-outline" title="Nothing sent yet" compact /> : <Card style={styles.list}>{done.map(row)}</Card>}
          </Section>
        </>
      )}
      <Card>
        <Toggle label="Show audit events" detail="Record views and screen actions sent to the CCWIS audit trail." value={showAudit} onChange={setShowAudit} />
      </Card>
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  flex: { flex: 1 },
  summary: { gap: space.md },
  summaryHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderBottomWidth: 1, borderBottomColor: colors.divider, paddingBottom: space.md },
  statusIcon: { width: 44, height: 44, borderRadius: radius.lg, justifyContent: 'center', alignItems: 'center' },
  list: { padding: 0 },
  item: { padding: space.lg, gap: space.xxs },
  itemHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  openAction: { width: '100%' },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.xs },
}));
