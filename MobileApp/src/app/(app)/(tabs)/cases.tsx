import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { totalVaultBytes } from '@/core/db/repos/attachments';
import { routes } from '@/features/routes';
import { useAppSession, useLiveQuery, useSyncStatus } from '@/runtime/SessionProvider';
import { myDay } from '@/services/briefcase';
import { CaseSummary } from '@/screens/case/CaseSummary';
import { CaseRow } from '@/screens/shell/parts';
import { Banner, Button, Card, EmptyState, Field, LoadingState, makeStyles, Screen, Section, space, Text, useLayout } from '@/ui';

/**
 * The briefcase (MOB-BRF-01, -02, -05; MOB-CASE-02): every case on the device with its offline copy,
 * a filter that works offline, and adding a case through search. On tablets the selected case opens
 * beside the list.
 */
export default function CasesScreen() {
  const styles = useStyles();
  const s = useAppSession();
  const router = useRouter();
  const layout = useLayout();
  const status = useSyncStatus();
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<{ kind: 'cps' | 'service'; id: string } | null>(null);
  const q = useLiveQuery(
    async ({ ctx }) => ({ day: await myDay(ctx), bytes: await totalVaultBytes(ctx.db), now: ctx.clock.now() }),
    ['case_record', 'contact', 'outbox', 'attachment'],
    [],
  );
  const data = q.data;
  const f = filter.trim().toLowerCase();
  const cases = (data?.day.cases ?? []).filter((c) => !f || `${c.caseNumber} ${c.caseLabel}`.toLowerCase().includes(f));
  const limit = s.settings;
  const mb = (n: number) => `${Math.round(n / 1_048_576)} MB`;

  const open = (kind: 'cps' | 'service', id: string) => {
    if (layout.split) setSelected({ kind, id });
    else router.push(routes.case(kind, id) as Href);
  };

  const list = (
    <Screen scrollKey={data ? 'tab:cases' : undefined} style={layout.split ? styles.listPane : undefined}>
      <Card style={styles.filters}>
        <View style={styles.head}>
          <Text variant="small" muted style={styles.flex}>
            {status?.reachability === 'online'
              ? 'While you are online, your assigned open cases stay on this device automatically.'
              : 'Offline: you are working from the copies on this device.'}
          </Text>
          <Button kind="secondary" icon="briefcase-plus-outline" label="Add a case" onPress={() => router.push(routes.search({ add: true }) as Href)} />
        </View>
        <Field label="Filter cases on this device" value={filter} onChangeText={setFilter} autoCorrect={false} placeholder="Name or case number" />
      </Card>
      {data && data.day.cases.length > limit.caseWarnCount ? (
        <Banner tone="warning">{`${data.day.cases.length} cases are on this device, above the agency's limit of ${limit.caseWarnCount}.`}</Banner>
      ) : null}
      {data ? (
        <Text variant="caption" muted>
          {`Files on this device: ${mb(data.bytes)} of ${mb(limit.maxFilesBytes)} · notes kept for ${limit.historyDays} days`}
        </Text>
      ) : null}
      <Section title={q.loading ? 'On this device' : `On this device (${cases.length})`}>
        {q.loading ? <LoadingState /> : data && cases.length === 0 ? (
          <EmptyState icon="briefcase-outline" title={f ? 'No case matches' : 'No cases on this device yet'} />
        ) : (
          cases.map((c) => (
            <CaseRow
              key={`${c.kind}:${c.id}`}
              c={c}
              now={data!.now}
              timeZone={s.ctx.timeZone}
              selected={selected?.id === c.id && selected.kind === c.kind}
              onPress={() => open(c.kind, c.id)}
            />
          ))
        )}
      </Section>
    </Screen>
  );

  if (!layout.split) return list;
  return (
    <View style={styles.split}>
      <View style={[styles.left, { width: Math.min(420, Math.max(320, layout.width * 0.38)) }]}>{list}</View>
      <View style={styles.right}>
        {selected ? (
          <CaseSummary key={`${selected.kind}:${selected.id}`} kind={selected.kind} id={selected.id} embedded />
        ) : (
          <View style={styles.placeholder}>
            <EmptyState icon="gesture-tap" title="Choose a case">
              The case summary opens here.
            </EmptyState>
          </View>
        )}
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  filters: { gap: space.lg },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' },
  flex: { flex: 1, minWidth: 180 },
  split: { flex: 1, flexDirection: 'row' },
  left: { borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.borderLight },
  listPane: { paddingHorizontal: space.md },
  right: { flex: 1 },
  placeholder: { padding: space.lg },
}));
