import { useEffect, useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Stack, useRouter, type Href } from 'expo-router';
import type { CaseKind } from '@/core/api/types';
import type { ContactState } from '@/core/db/repos/contacts';
import { caseActions } from '@/features/registry';
import { routes } from '@/features/routes';
import { useAppSession, useLiveQuery, useSyncStatus } from '@/runtime/SessionProvider';
import { recordViewed } from '@/services/audit';
import { caseEntityType, refreshFromCcwis, removeCase } from '@/services/briefcase';
import { caseSummary, roleLabel } from '@/services/summary';
import { Badge, Banner, Button, Card, EmptyState, FormSection, Icon, type IconName, KeyValue, ListGroup, ListRow, LoadingState, makeStyles, NavigationHeader, Screen, Section, space, Text, type Tone, useColors } from '@/ui';
import { agoText, birthAndAge, caseTypeLabel, dateText, dateTimeText, personName, plural } from '../format';
import { DueLine } from '../shell/parts';
import { useReadAloud } from '@/features/visits/hooks';
import { intakeSummarySpeechText } from '@/features/visits/read-aloud/speech-text';
import { ReadAloudButton } from '@/features/visits/ui/ReadAloudButton';
import { PersonAvatar } from '@/features/media/ui/person';

/**
 * Case summary, read-only offline (MOB-SUM-01..05): header, key dates, what is due, warnings and
 * alerts, people, the intake summary, recent notes (pinned first) and prior reports. Opening it is
 * audited (MOB-SUM-06). Online, it pulls the current CCWIS data first (MOB-CASE-02).
 */
const NOTE_STATE: Record<ContactState, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  queued: { label: 'Waiting to send', tone: 'info' },
  sending: { label: 'Sending', tone: 'info' },
  synced: { label: 'In CCWIS', tone: 'success' },
  attention: { label: 'Needs attention', tone: 'error' },
};

export function CaseSummary({ kind, id, embedded }: { kind: CaseKind; id: string; embedded?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const s = useAppSession();
  const router = useRouter();
  const { fontScale } = useWindowDimensions();
  const status = useSyncStatus();
  const [refreshing, setRefreshing] = useState(false);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const [message, setMessage] = useState<{ tone: Tone; text: string } | null>(null);
  const [removing, setRemoving] = useState(false);
  const q = useLiveQuery(({ ctx }) => caseSummary(ctx, kind, id), ['case_record', 'contact', 'outbox'], [kind, id]);
  const viewed = useRef<string | null>(null);
  const online = status?.reachability === 'online';

  // MOB-SUM-06: every opening is a record view in the CCWIS audit trail (sent at the next sync).
  useEffect(() => {
    const key = `${kind}:${id}`;
    if (viewed.current === key) return;
    viewed.current = key;
    void recordViewed(s.ctx, caseEntityType(kind), id, { kind, id }).catch(() => undefined);
  }, [s, kind, id]);

  // MOB-CASE-02: online, show current CCWIS data; offline, the device copy and its age.
  const refresh = async () => {
    setRefreshing(true);
    const r = await refreshFromCcwis(s.ctx, s.api);
    setRefreshing(false);
    if (r.ok) setCheckedAt(s.clock.now());
    else setMessage({ tone: 'warning', text: r.message });
  };
  useEffect(() => {
    // When the case opens, or CCWIS becomes reachable while it is open.
    if (!online) return;
    let live = true;
    void refreshFromCcwis(s.ctx, s.api).then((r) => {
      if (live && r.ok) setCheckedAt(s.clock.now());
    });
    return () => {
      live = false;
    };
  }, [s, kind, id, online]);

  const go = (href: string) => router.push(href as Href);
  const data = q.data;
  const refreshAction = (
    <Button
      kind="quiet"
      icon="refresh"
      iconOnly
      label="Refresh from CCWIS"
      busy={refreshing}
      onPress={() => void refresh()}
    />
  );
  const header = embedded ? null : (
    <Stack.Screen
      options={{
        header: ({ back, navigation, options, route }) => (
          <NavigationHeader
            title={options.title ?? route.name}
            onBack={back ? navigation.goBack : undefined}
            right={data ? refreshAction : undefined}
          />
        ),
      }}
    />
  );
  if (q.loading) return <Screen>{header}<LoadingState /></Screen>;
  if (!data) {
    return (
      <Screen>
        {header}
        <EmptyState icon="briefcase-remove-outline" title="This case is not on this device">
          It may have been removed after CCWIS reassigned, closed, sealed or restricted it.
        </EmptyState>
      </Screen>
    );
  }

  const { stored, labels, now } = data;
  const c = stored.data;
  const tz = s.ctx.timeZone;
  const actions = caseActions(stored);
  const personAlerts = c.people.flatMap((p) => (p.alerts ?? []).map((a) => ({ ...a, who: personName(p) })));
  const visitsThisMonth = (c.visits ?? []).filter((v) => v.visitedThisMonth);
  const removalText: Record<string, string> = {
    reassigned: 'CCWIS reassigned this case.',
    closed: 'CCWIS closed this case.',
    sealed: 'This case was sealed.',
    restricted: 'This case is now restricted.',
    'no-longer-eligible': 'This case is no longer in your briefcase.',
  };

  const remove = async () => {
    setRemoving(true);
    const r = await removeCase(s.ctx, s.api, kind, id);
    setRemoving(false);
    if (!r.ok) setMessage({ tone: 'error', text: r.message });
    else if (!embedded) router.back();
  };

  return (
    <Screen scrollKey={`case:${embedded ? 'briefcase' : 'screen'}:${kind}:${id}`} refreshing={refreshing} onRefresh={() => void refresh()}>
      {header}
      {message ? <Banner tone={message.tone}>{message.text}</Banner> : null}
      {stored.removalPending ? (
        <Banner tone="warning" title="Leaving this device">
          {`${removalText[stored.removalPending] ?? 'This case is leaving your briefcase.'} It stays on this device until its unsent work reaches CCWIS.`}
        </Banner>
      ) : null}

      <Card style={styles.identity}>
        <View style={styles.caseHeading}>
          <Text variant="title" accessibilityRole="header" style={styles.flex}>{c.caseLabel}</Text>
          {embedded ? refreshAction : null}
        </View>
        <Text muted>{`${c.caseNumber} · ${caseTypeLabel(kind)}`}</Text>
        <View style={styles.badges}>
          <Badge label={c.statusLabel} tone="info" />
          {c.pathway ? <Badge label={`Pathway: ${c.pathway}`} /> : null}
          {data.unsent ? <Badge label={`${data.unsent} unsent`} tone="info" /> : null}
        </View>
      </Card>

      {c.warnings.length + personAlerts.length > 0 ? (
        <Section title="Warnings and alerts">
          <Card accent={colors.warning}>
            {c.warnings.map((w, i) => (
              <View key={`w${i}`} style={styles.alert}>
                <Icon name="alert-outline" color={colors.warningDark} size={20} />
                <View style={styles.flex}>
                  <Text variant="label">{w.label}</Text>
                  {w.detail ? <Text variant="small">{w.detail}</Text> : null}
                </View>
              </View>
            ))}
            {personAlerts.map((a, i) => (
              <View key={`p${i}`} style={styles.alert}>
                <Icon name="medical-bag" color={colors.warningDark} size={20} />
                <View style={styles.flex}>
                  <Text variant="label">{`${a.who}: ${a.label}`}</Text>
                  {a.detail ? <Text variant="small">{a.detail}</Text> : null}
                </View>
              </View>
            ))}
          </Card>
        </Section>
      ) : null}

      {actions.length > 0 ? (
        <Section title="Case actions">
          <View style={styles.actions}>
            {actions.map((a) => {
              const primary = a.key === 'visits.record' || (a.order !== undefined && a.order < 10);
              return (
                <Button
                  key={a.key}
                  label={a.label}
                  icon={a.icon as IconName}
                  kind={primary ? 'primary' : 'secondary'}
                  style={primary ? styles.primaryAction : [styles.action, { flexBasis: 168 * fontScale }]}
                  onPress={() => go(a.href)}
                />
              );
            })}
          </View>
        </Section>
      ) : null}

      <Section title="Due">
        {data.due.length === 0 ? (
          <EmptyState icon="calendar-check-outline" title="Nothing is due on this case" compact />
        ) : (
          <Card>{data.due.map((d) => <DueLine key={d.key} item={d} now={now} timeZone={tz} />)}</Card>
        )}
        {visitsThisMonth.length > 0 ? (
          <Card>
            {visitsThisMonth.map((v) => {
              const p = c.people.find((x) => x.personId === v.personId);
              return (
                <Text key={v.personId} variant="small" muted>
                  {`${p ? personName(p) : 'Child'}: visited this month${v.inResidenceThisMonth ? ' (in residence)' : ''}`}
                </Text>
              );
            })}
          </Card>
        ) : null}
      </Section>

      <FormSection title="Case details" compact>
        <KeyValue label="Worker" value={c.worker?.name ?? 'Unassigned'} />
        <KeyValue
          label="Supervisor"
          // Keep the phone number and extension together when the name wraps.
          value={c.supervisor ? `${c.supervisor.name}${c.supervisor.phone ? ` · ${c.supervisor.phone.replace(/ /g, '\u00A0')}${c.supervisor.phoneExtension ? `\u00A0ext.\u00A0${c.supervisor.phoneExtension}` : ''}` : ''}` : 'None'}
        />
        <KeyValue label={kind === 'cps' ? 'Opened' : 'Case start'} value={dateText(c.startedAt, tz)} />
        {c.reportReceivedAt ? <KeyValue label="Report received" value={dateTimeText(c.reportReceivedAt, tz)} /> : null}
        <View style={styles.fresh} accessible accessibilityLiveRegion="polite">
          <Icon name={checkedAt ? 'cloud-check-outline' : 'cellphone-check'} size={18} color={colors.textMuted} />
          <Text variant="small" muted style={styles.flex}>
            {checkedAt
              ? `Current CCWIS data, checked ${dateTimeText(new Date(checkedAt).toISOString(), tz)}. Offline copy until ${dateText(stored.expiresAt, tz)}.`
              : `Copy on this device from ${agoText(stored.refreshedAt, now)} (${dateTimeText(stored.refreshedAt, tz)}). Offline copy until ${dateText(stored.expiresAt, tz)}.`}
          </Text>
        </View>
      </FormSection>

      <Section title={`People (${c.people.length})`}>
        {c.people.length === 0 ? (
          <EmptyState icon="account-multiple-outline" title="No people on this case on this device" compact />
        ) : (
          <ListGroup>
            {c.people.map((p, i) => (
              <ListRow
                key={p.personId}
                icon={p.photoDocumentId ? 'account-box' : 'account'}
                title={personName(p)}
                detail={[
                  p.roles.map((r) => roleLabel(labels, kind, r)).join(', '),
                  birthAndAge(p.person?.birthDate, now, tz),
                  p.addresses?.some((a) => a.confidential) ? 'Confidential address' : null,
                  p.alerts?.length ? plural(p.alerts.length, 'alert') : null,
                ]}
                trailing={p.photoDocumentId ? <PersonAvatar personId={p.personId} photoDocumentId={p.photoDocumentId} name={personName(p)} size={40} /> : null}
                onPress={() => go(routes.person(p.personId, { kind, caseId: id }))}
                last={i === c.people.length - 1}
              />
            ))}
          </ListGroup>
        )}
      </Section>

      {kind === 'cps' && c.intakeSummary ? (
        <Section
          title="Intake summary"
          action={
            <IntakeReadAloud
              readKey={`intake:${id}`}
              text={() =>
                intakeSummarySpeechText(
                  {
                    ...c.intakeSummary!,
                    allegations: c.intakeSummary!.allegations.map((a) => ({ ...a, maltreatment: labels('maltreatment-type', a.maltreatment) })),
                  },
                  tz,
                )
              }
            />
          }
        >
          <Card>
            <KeyValue label="Report" value={c.intakeSummary.reportNumber} />
            <KeyValue label="Received" value={dateTimeText(c.intakeSummary.receivedAt, tz)} />
            {c.intakeSummary.responseLabel ? <KeyValue label="Response" value={c.intakeSummary.responseLabel} /> : null}
            {c.intakeSummary.allegations.length ? (
              <View style={styles.block}>
                <Text variant="label">Allegations</Text>
                {c.intakeSummary.allegations.map((a, i) => (
                  <Text key={i} variant="small">
                    {`${a.victimName}: ${labels('maltreatment-type', a.maltreatment)}${a.maltreatorName ? ` (alleged: ${a.maltreatorName})` : ''}`}
                  </Text>
                ))}
              </View>
            ) : null}
            {c.intakeSummary.narrative ? (
              <View style={styles.block}>
                <Text variant="label">Narrative</Text>
                <Text selectable={false}>{c.intakeSummary.narrative}</Text>
              </View>
            ) : null}
          </Card>
        </Section>
      ) : null}

      <Section title={`Contact notes (${data.notes.length})`}>
        {data.notes.length === 0 ? (
          <EmptyState icon="note-text-outline" title="No contact notes on this device" compact />
        ) : (
          <ListGroup>
            {data.notes.map((n, i) => {
              const st = NOTE_STATE[n.state];
              return (
                <ListRow
                  key={n.id}
                  icon={n.pinned ? 'pin' : 'note-text-outline'}
                  title={`${n.title}${n.completed === false ? ' (attempted)' : ''}`}
                  detail={[
                    `${n.occurredAt ? dateTimeText(n.occurredAt, tz) : 'No date yet'} · ${n.author}${n.contactNumber ? ` · ${n.contactNumber}` : ''}`,
                    n.excerpt || null,
                    n.addenda ? plural(n.addenda, 'addendum', 'addenda') : null,
                  ]}
                  trailing={<Badge label={n.pinned && n.state === 'synced' ? 'Pinned' : st.label} tone={n.pinned && n.state === 'synced' ? 'info' : st.tone} />}
                  onPress={() => go(routes.visit(n.id))}
                  last={i === data.notes.length - 1}
                />
              );
            })}
          </ListGroup>
        )}
      </Section>

      {c.relatedReports.length > 0 ? (
        <Section title="Prior reports on these people">
          <ListGroup>
            {c.relatedReports.map((r, i) => (
              <ListRow
                key={r.id}
                icon="file-clock-outline"
                title={r.reportNumber}
                detail={[
                  `Received ${dateText(r.receivedAt, tz)}${r.decision ? ` · ${r.decision}` : ''}${r.caseNumber ? ` · ${r.caseNumber}` : ''}`,
                  r.people.join(', '),
                ]}
                last={i === c.relatedReports.length - 1}
              />
            ))}
          </ListGroup>
        </Section>
      ) : null}

      {c.assessments && c.assessments.length > 0 ? (
        <Section title="Assessments in progress">
          <ListGroup>
            {c.assessments.map((a, i) => (
              <ListRow key={a.id} icon="clipboard-text-outline" title={a.label} detail={`${a.status} · updated ${dateText(a.updatedAt, tz)}`} last={i === c.assessments!.length - 1} />
            ))}
          </ListGroup>
        </Section>
      ) : null}

      {stored.addedByWorker ? (
        <Section title="Briefcase">
          <Card>
            <Text variant="small" muted>
              You added this case to your device. Removing it deletes the offline copy; CCWIS keeps everything.
            </Text>
            <Button kind="secondary" icon="briefcase-remove-outline" label="Remove from this device" busy={removing} onPress={() => void remove()} />
          </Card>
        </Section>
      ) : null}
      <View style={{ height: space.xl }} />
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  identity: { backgroundColor: colors.infoLight, borderColor: colors.infoBorder },
  caseHeading: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginVertical: space.xs },
  fresh: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, marginTop: space.sm },
  flex: { flex: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  primaryAction: { width: '100%' },
  action: { flexGrow: 1, minHeight: 52 },
  alert: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, paddingVertical: space.xs },
  block: { gap: space.xxs, marginTop: space.sm },
}));

/** MOB-VIS-09: the report's intake summary read aloud with the device's text-to-speech. */
function IntakeReadAloud({ readKey, text }: { readKey: string; text: () => string }) {
  const { reader, state } = useReadAloud();
  return <ReadAloudButton reader={reader} state={state} readKey={readKey} text={text} what="the intake summary" />;
}
