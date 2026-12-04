import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import type { SearchHit } from '@/core/api/types';
import { routes } from '@/features/routes';
import { useAppSession, useLiveQuery, useSyncStatus } from '@/runtime/SessionProvider';
import { addCase, searchCcwis, searchOnDevice } from '@/services/briefcase';
import { caseTypeLabel } from '@/screens/format';
import { Badge, Banner, Button, Card, EmptyState, Field, ListGroup, ListRow, LoadingState, Screen, Section, space } from '@/ui';

const HIT_LABEL: Record<SearchHit['type'], string> = {
  person: 'Person',
  report: 'Report',
  case: 'Case',
  provider: 'Provider',
  document: 'Document',
};

/**
 * Search (MOB-CASE-03): the cases on the device by name or case number, offline and as you type;
 * all of CCWIS within the worker's permissions when online. A case CCWIS lets the worker read can
 * be added to the device (MOB-BRF-02); CCWIS refuses restricted and sealed cases. Opened from
 * Cases' "Add a case" (mode=add), the screen is titled "Add a case" and says how to add one.
 */
export default function SearchRoute() {
  const s = useAppSession();
  const router = useRouter();
  const status = useSyncStatus();
  const [text, setText] = useState('');
  const [remote, setRemote] = useState<{ query: string; hits: SearchHit[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const online = status?.reachability === 'online';
  const addMode = useLocalSearchParams<{ mode?: string }>().mode === 'add';
  const local = useLiveQuery(({ ctx }) => searchOnDevice(ctx, text), ['case_record'], [text]);

  const runRemote = async () => {
    setMessage(null);
    setBusy(true);
    const r = await searchCcwis(s.ctx, s.api, text);
    setBusy(false);
    if (r.ok) setRemote({ query: text.trim(), hits: r.hits });
    else setMessage(r.message);
  };

  const add = async (h: SearchHit) => {
    if (!h.caseKind) return;
    setAdding(h.id);
    const r = await addCase(s.ctx, s.api, h.caseKind, h.id);
    setAdding(null);
    if (!r.ok) setMessage(r.message);
    else router.push(routes.case(h.caseKind, h.id) as Href);
  };

  const results = local.data ?? [];
  return (
    <Screen>
      {addMode ? <Stack.Screen options={{ title: 'Add a case' }} /> : null}
      {addMode ? (
        <Banner tone="info">
          {online
            ? 'Find the case in CCWIS: type the case number or family name, choose Search CCWIS, then Add to device. Only cases CCWIS lets you read are offered.'
            : 'Adding a case needs a connection to CCWIS. You can still search the cases already on this device.'}
        </Banner>
      ) : null}
      <Card style={styles.search}>
        <Field
          label="Name or case number"
          value={text}
          onChangeText={setText}
          autoFocus
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => online && void runRemote()}
          hint="Cases on this device show as you type. Search CCWIS needs a connection."
        />
        <Button
          icon="cloud-search-outline"
          label={online ? 'Search CCWIS' : 'Search CCWIS (offline)'}
          disabled={!online || text.trim().length < 2}
          busy={busy}
          block
          onPress={() => void runRemote()}
        />
      </Card>
      {message ? <Banner tone="error">{message}</Banner> : null}

      <Section title={`On this device (${results.length})`}>
        {text.trim().length < 2 ? (
          <EmptyState icon="magnify" title="Type at least 2 letters or digits" compact />
        ) : local.loading ? <LoadingState /> : results.length === 0 ? (
          <EmptyState icon="briefcase-search-outline" title="No matching cases on this device" compact />
        ) : (
          <ListGroup>
            {results.map((c, i) => (
              <ListRow
                key={`${c.kind}:${c.id}`}
                icon="briefcase-outline"
                title={`${c.data.caseNumber} ${c.data.caseLabel}`}
                detail={`${caseTypeLabel(c.kind)} · ${c.data.statusLabel}`}
                onPress={() => router.push(routes.case(c.kind, c.id) as Href)}
                last={i === results.length - 1}
              />
            ))}
          </ListGroup>
        )}
      </Section>

      {remote ? (
        <Section title={`In CCWIS for “${remote.query}” (${remote.hits.length})`}>
          {remote.hits.length === 0 ? (
            <EmptyState icon="magnify" title="No results in CCWIS" />
          ) : (
            <ListGroup>
              {remote.hits.map((h, i) => {
                const canAdd = h.type === 'case' && !!h.caseKind && !h.onDevice;
                return (
                  <ListRow
                    key={`${h.type}:${h.id}`}
                    icon={h.type === 'person' ? 'account' : h.type === 'case' ? 'briefcase-outline' : 'file-outline'}
                    title={h.title}
                    detail={[`${HIT_LABEL[h.type]}${h.caseKind ? ` · ${caseTypeLabel(h.caseKind)}` : ''}`, h.summary]}
                    trailing={
                      h.onDevice ? (
                        <Badge label="On device" tone="success" />
                      ) : canAdd ? (
                        <Button kind="secondary" label="Add to device" busy={adding === h.id} onPress={() => void add(h)} />
                      ) : null
                    }
                    onPress={
                      h.onDevice && h.type === 'case' && h.caseKind
                        ? () => router.push(routes.case(h.caseKind!, h.id) as Href)
                        : h.onDevice && h.type === 'person'
                          ? () => router.push(routes.person(h.id) as Href)
                          : undefined
                    }
                    last={i === remote.hits.length - 1}
                  />
                );
              })}
            </ListGroup>
          )}
        </Section>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({ search: { gap: space.md } });
