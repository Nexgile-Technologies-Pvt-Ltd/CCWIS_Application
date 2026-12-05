import { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, View, type ImageLoadEvent } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { formatDate } from '@/core/util/time';
import { documentCategories } from '@/features/media/api';
import { getKept, readKept, releaseDocument } from '@/features/media/documents';
import { fitBox } from '@/features/media/ui/draw';
import { documentTypeLabel, documentViewer, formatSize } from '@/features/media/ui/format';
import { toDataUri, useMediaContext } from '@/features/media/ui/hooks';
import { categoryText } from '@/features/media/ui/parts';
import { PdfView } from '@/features/media/viewer/PdfView';
import { useLiveQuery } from '@/runtime/SessionProvider';
import { recordViewed } from '@/services/audit';
import { Banner, Button, Card, ConfirmationCard, EmptyState, fixedColors, Icon, KeyValue, LoadingState, Screen, space, Text, useColors, useLayout } from '@/ui';

/**
 * A kept CCWIS document in the app's own viewer (MOB-BRF-03): a PDF is drawn by the locked-down
 * pdf.js viewer, a photo is shown as an image, and a Word file shows its details, since it opens in
 * CCWIS on the web. The bytes are decrypted into memory only; nothing is written in plain form.
 */
export default function KeptDocumentScreen() {
  const colors = useColors();
  const { docId } = useLocalSearchParams<{ docId: string }>();
  const id = docId ? String(docId) : null;
  const ctx = useMediaContext();
  const router = useRouter();
  const layout = useLayout();
  const q = useLiveQuery(
    async ({ db }) => ({ kept: id ? await getKept(db, id) : null, categories: await documentCategories(db) }),
    ['kept_document', 'ref_data'],
    [id],
  );
  const doc = q.data?.kept?.state === 'kept' ? q.data.kept : null;
  const viewer = doc ? documentViewer(doc.contentType) : 'none';

  const [bytes, setBytes] = useState<{ id: string; data: Uint8Array | null; failed: boolean } | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const docKey = doc?.documentId ?? null;
  const caseKind = doc?.caseKind ?? null;
  const caseId = doc?.caseId ?? null;
  useEffect(() => {
    if (!docKey) return;
    void recordViewed(ctx, 'documents.document', docKey, caseKind && caseId ? { kind: caseKind, id: caseId } : null).catch(() => undefined);
  }, [ctx, docKey, caseKind, caseId]);

  useEffect(() => {
    if (!docKey || viewer === 'none') return;
    let live = true;
    readKept(ctx, docKey).then(
      (data) => {
        if (live) setBytes({ id: docKey, data, failed: false });
      },
      () => {
        if (live) setBytes({ id: docKey, data: null, failed: true });
      },
    );
    return () => {
      live = false;
    };
  }, [ctx, docKey, viewer]);

  if (!id || (q.data && !doc)) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Document' }} />
        <EmptyState icon="file-remove-outline" title="This document is not on this device">
          {'Online, open the case\'s documents and turn on "Keep on this device".'}
        </EmptyState>
      </Screen>
    );
  }
  if (!doc) return (
    <Screen>
      <Stack.Screen options={{ title: 'Document' }} />
      {q.error ? <Banner tone="error">This document could not be opened on this device.</Banner> : <LoadingState label="Opening the document…" />}
    </Screen>
  );

  const mine = bytes?.id === doc.documentId ? bytes : null;
  const category = q.data?.categories.find((c) => c.key === doc.categoryKey)?.label ?? categoryText(doc.categoryKey);
  const frameW = layout.width - 2 * layout.gutter;

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await releaseDocument(ctx, doc.documentId);
      router.back();
    } catch {
      setError('That did not work. Try again.');
      setBusy(false);
    }
  };

  const removeControl = confirm ? (
    <ConfirmationCard
      title="Remove from this device?"
      description="It stays in CCWIS. Keep it again when you are online."
      cancelLabel="Keep it"
      confirmLabel="Remove"
      busy={busy}
      cancelDisabled={busy}
      onCancel={() => setConfirm(false)}
      onConfirm={() => void remove()}
    />
  ) : (
    <Button kind="danger-outline" icon="delete-outline" label="Remove from this device" block onPress={() => setConfirm(true)} />
  );

  const details = (
    <Card>
      <KeyValue label="Category" value={category} />
      <KeyValue label="Type" value={documentTypeLabel(doc.contentType)} />
      {doc.sizeBytes !== null ? <KeyValue label="Size" value={formatSize(doc.sizeBytes)} /> : null}
      {doc.createdAt ? <KeyValue label="Added in CCWIS" value={formatDate(Date.parse(doc.createdAt), ctx.timeZone)} /> : null}
      <KeyValue label="Kept on this device" value={formatDate(Date.parse(doc.keptAt), ctx.timeZone)} />
    </Card>
  );

  if (viewer === 'pdf') {
    return (
      <Screen scroll={false}>
        <Stack.Screen options={{ title: doc.title }} />
        {error ? <Banner tone="error">{error}</Banner> : null}
        {mine?.data ? (
          <PdfView bytes={mine.data} title={doc.title} />
        ) : (
          <View style={styles.fill}>
            {mine?.failed ? <Banner tone="error">This document could not be opened on this device.</Banner> : <LoadingState label="Opening the document…" />}
          </View>
        )}
        <View style={styles.footer}>{removeControl}</View>
      </Screen>
    );
  }

  if (viewer === 'image') {
    const box = size ? fitBox(size, { width: frameW, height: layout.height * 0.65 }) : { width: frameW, height: frameW * 0.75 };
    const uri = mine?.data ? toDataUri(mine.data, doc.contentType) : null;
    return (
      <Screen>
        <Stack.Screen options={{ title: doc.title }} />
        <ScrollView
          style={[styles.photo, { width: box.width, height: box.height }]}
          contentContainerStyle={styles.center}
          maximumZoomScale={4}
          minimumZoomScale={1}
          centerContent
        >
          {uri ? (
            <Image
              source={{ uri }}
              style={{ width: box.width, height: box.height }}
              resizeMode="contain"
              onLoad={(e: ImageLoadEvent) => {
                const s = e.nativeEvent.source;
                if (s?.width && s.height && (s.width !== size?.width || s.height !== size?.height)) setSize({ width: s.width, height: s.height });
              }}
              accessibilityLabel={`Photo: ${doc.title}`}
            />
          ) : mine?.failed ? (
            <Text color={fixedColors.white} center>The photo could not be opened on this device.</Text>
          ) : <LoadingState label="Opening the photo…" />}
        </ScrollView>
        <Text variant="heading">{doc.title}</Text>
        {error ? <Banner tone="error">{error}</Banner> : null}
        {details}
        {removeControl}
      </Screen>
    );
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: doc.title }} />
      <Card>
        <View style={styles.kindCard}>
          <Icon name="file-word-outline" size={40} color={colors.primary} />
          <Text variant="heading" center>
            {doc.title}
          </Text>
        </View>
      </Card>
      <Banner tone="info">Word files open in CCWIS on the web. This app cannot show them.</Banner>
      {error ? <Banner tone="error">{error}</Banner> : null}
      {details}
      {removeControl}
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.sm },
  footer: { paddingVertical: space.sm },
  photo: { alignSelf: 'center', backgroundColor: '#000' },
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  kindCard: { alignItems: 'center', gap: space.sm, paddingVertical: space.lg },
});
