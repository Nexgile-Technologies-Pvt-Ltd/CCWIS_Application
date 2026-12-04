import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import type { CaseKind } from '@/core/api/types';
import { formatDate } from '@/core/util/time';
import { routes } from '@/features/routes';
import { documentCategories } from '@/features/media/api';
import {
  DocumentError,
  keepDocument,
  keptCaseDocuments,
  listCaseDocuments,
  releaseDocument,
  storedBytes,
  type CcwisDocument,
  type OnlineDeps,
} from '@/features/media/documents';
import { categoryText } from '@/features/media/ui/parts';
import { documentTypeLabel, formatSize } from '@/features/media/ui/format';
import { useMediaContext } from '@/features/media/ui/hooks';
import { useAppSession, useLiveQuery, useSyncStatus } from '@/runtime/SessionProvider';
import { Badge, Banner, Button, Card, EmptyState, Icon, LoadingState, makeStyles, radius, Screen, Section, space, Text, Toggle, useColors } from '@/ui';

interface Row {
  id: string;
  title: string;
  categoryKey: string;
  contentType: string;
  createdAt: string | null;
  scanStatus: string;
  remote: CcwisDocument | null;
}

/**
 * The case's documents in CCWIS (MOB-BRF-03, "documents the worker selects"). Online, the list comes
 * from CCWIS in the categories the worker may read, each with a "Keep on this device" switch; a kept
 * document is downloaded straight into the encrypted vault. Offline, only kept documents are listed
 * and they open in the app's own viewer. Kept documents leave the device with the case (MOB-BRF-05).
 */
export default function CaseDocumentsScreen() {
  const colors = useColors();
  const styles = useStyles();
  const params = useLocalSearchParams<{ kind?: string; caseId?: string }>();
  const kind: CaseKind | null = params.kind === 'cps' || params.kind === 'service' ? params.kind : null;
  const caseId = params.caseId ? String(params.caseId) : null;
  const s = useAppSession();
  const ctx = useMediaContext();
  const router = useRouter();
  const status = useSyncStatus();
  const offline = status?.reachability === 'offline';

  const deps = useMemo<OnlineDeps>(
    () => ({ api: s.api, fetch: (url, init) => fetch(url, init), settings: () => s.settings, lowBandwidth: () => s.engine.getStatus().lowBandwidth }),
    [s],
  );
  const local = useLiveQuery(
    async ({ db }) => {
      if (!kind || !caseId) return null;
      const mine = await db.all<{ id: string }>('SELECT id FROM attachment WHERE case_kind = ? AND case_id = ?', [kind, caseId]);
      return {
        kept: await keptCaseDocuments(db, kind, caseId),
        bytes: await storedBytes(db),
        categories: await documentCategories(db),
        mine: new Set(mine.map((m) => m.id)),
      };
    },
    ['kept_document', 'attachment', 'ref_data'],
    [kind, caseId],
  );
  const [remote, setRemote] = useState<{ docs: CcwisDocument[] | null; error: string | null; loading: boolean }>({ docs: null, error: null, loading: false });
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [rowError, setRowError] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!kind || !caseId) return;
    setRemote((r) => ({ ...r, loading: true }));
    try {
      setRemote({ docs: await listCaseDocuments(deps, kind, caseId), error: null, loading: false });
    } catch (e) {
      setRemote((r) => ({ docs: r.docs, error: e instanceof DocumentError ? e.message : 'The documents could not be listed.', loading: false }));
    }
  }, [deps, kind, caseId]);

  useEffect(() => {
    if (!offline) void load();
  }, [offline, load]);

  if (!kind || !caseId) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Documents' }} />
        <EmptyState icon="link-variant-off" title="This link is incomplete">
          Go back and open the case again.
        </EmptyState>
      </Screen>
    );
  }

  const data = local.data;
  const keptIds = new Set(data?.kept.map((k) => k.documentId) ?? []);
  const label = (key: string) => data?.categories.find((c) => c.key === key)?.label ?? categoryText(key);
  const showRemote = !offline && remote.docs !== null;
  const rows: Row[] = showRemote
    ? [
        ...remote.docs!.map((d) => ({ id: d.id, title: d.title, categoryKey: d.categoryKey, contentType: d.contentType, createdAt: d.createdAt, scanStatus: d.scanStatus, remote: d })),
        // Kept documents CCWIS no longer lists for this worker stay until released.
        ...(data?.kept ?? [])
          .filter((k) => !remote.docs!.some((d) => d.id === k.documentId))
          .map((k) => ({ id: k.documentId, title: k.title, categoryKey: k.categoryKey, contentType: k.contentType, createdAt: k.createdAt, scanStatus: 'clean', remote: null })),
      ]
    : (data?.kept ?? []).map((k) => ({ id: k.documentId, title: k.title, categoryKey: k.categoryKey, contentType: k.contentType, createdAt: k.createdAt, scanStatus: 'clean', remote: null }));

  const loadingRows = rows.length === 0 && (local.loading || (!offline && !showRemote && !remote.error));
  const listTitle = showRemote ? `In CCWIS (${rows.length})` : `On this device (${rows.length})`;
  const toggle = async (row: Row, on: boolean) => {
    setBusy((b) => ({ ...b, [row.id]: true }));
    setRowError(({ [row.id]: _gone, ...rest }) => rest);
    try {
      if (on && row.remote) await keepDocument(ctx, deps, kind, caseId, row.remote);
      else if (!on) await releaseDocument(ctx, row.id);
    } catch (e) {
      setRowError((r) => ({ ...r, [row.id]: e instanceof DocumentError ? e.message : 'That did not work. Try again.' }));
    } finally {
      setBusy(({ [row.id]: _done, ...rest }) => rest);
    }
  };

  const open = (href: string) => router.push(href as Href);
  const scrollKey = data && (showRemote || offline || remote.error)
    ? `documents:${kind}:${caseId}:${showRemote ? 'online' : 'kept'}`
    : undefined;

  return (
    <Screen scrollKey={scrollKey} refreshing={remote.loading && !loadingRows} onRefresh={offline ? undefined : () => void load()}>
      <Stack.Screen options={{ title: 'Documents' }} />
      <Text muted>Keep the documents you need for visits. They stay encrypted inside this app and leave the device with the case.</Text>
      {offline ? <Banner tone="warning">Offline: showing the documents kept on this device.</Banner> : null}
      {!offline && remote.error ? <Banner tone="warning">{`${remote.error} Showing the documents kept on this device.`}</Banner> : null}
      {local.error ? <Banner tone="error">{`Could not read this device's documents. ${local.error.message}`}</Banner> : null}
      {data ? (
        <Text variant="caption" muted>
          {`Files on this device: ${formatSize(data.bytes)} of ${formatSize(s.settings.maxFilesBytes)}`}
        </Text>
      ) : null}

      <Section title={loadingRows ? undefined : listTitle}>
        {loadingRows ? <LoadingState /> : rows.length === 0 ? (
          <EmptyState icon="file-document-multiple-outline" title={showRemote ? 'No documents on this case' : 'No documents kept on this device'}>
            {showRemote ? 'Documents added to the case in CCWIS show here.' : 'Online, turn on "Keep on this device" for the documents you need.'}
          </EmptyState>
        ) : (
          rows.map((row) => {
            const kept = keptIds.has(row.id);
            const mine = data?.mine.has(row.id) ?? false;
            const checking = row.scanStatus !== 'clean';
            const detail = [label(row.categoryKey), row.createdAt ? formatDate(Date.parse(row.createdAt), ctx.timeZone) : null, documentTypeLabel(row.contentType)]
              .filter(Boolean)
              .join(' · ');
            return (
              <Card key={row.id}>
                <View style={styles.row}>
                  <View style={styles.document}>
                    <View style={styles.icon}>
                      <Icon name="file-document-outline" color={colors.primary} size={20} />
                    </View>
                    <View style={styles.name}>
                      <Text variant="subheading">{row.title}</Text>
                      <Text variant="small" muted>{detail}</Text>
                    </View>
                  </View>
                  {mine ? (
                    <View style={styles.actions}>
                      <Badge label="Sent from this device" tone="info" />
                      <Button kind="quiet" label="Open" icon="eye-outline" onPress={() => open(routes.attachment(row.id))} />
                    </View>
                  ) : (
                    <>
                      {checking ? <Badge label="Being checked for viruses" tone="warning" /> : null}
                      <Toggle
                        label="Keep on this device"
                        detail={checking ? 'It can be kept once the check is done.' : kept ? 'Opens offline.' : undefined}
                        value={kept}
                        onChange={(v) => void toggle(row, v)}
                        disabled={!!busy[row.id] || checking || (!kept && (offline || !row.remote))}
                      />
                      {rowError[row.id] ? <Banner tone="error">{rowError[row.id]!}</Banner> : null}
                      {kept ? (
                        <View style={styles.actions}>
                          <Button kind="secondary" label="Open" icon="eye-outline" onPress={() => open(routes.keptDocument(row.id))} />
                        </View>
                      ) : null}
                    </>
                  )}
                </View>
              </Card>
            );
          })
        )}
      </Section>
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  row: { gap: space.sm },
  document: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderBottomWidth: 1, borderBottomColor: colors.divider, paddingBottom: space.sm },
  icon: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  name: { flex: 1, gap: space.xxs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
}));
