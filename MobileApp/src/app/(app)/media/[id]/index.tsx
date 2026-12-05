import { useState } from 'react';
import { Image, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { formatDateTime } from '@/core/util/time';
import { routes } from '@/features/routes';
import { discardAttachment, documentCategories, getAttachmentView, retryAttachment, sendNow, updateDetails } from '@/features/media/api';
import type { FieldProblem } from '@/features/media/rules';
import { fitBox } from '@/features/media/ui/draw';
import { actionError, annotationStatus, formatDuration, formatSize, kindIcon, kindLabel, ownerLabel, statusTone } from '@/features/media/ui/format';
import { useMediaContext, useVaultImage } from '@/features/media/ui/hooks';
import { DetailsForm, MarksLayer, StatusBadge, categoryText } from '@/features/media/ui/parts';
import { SavedVideoPreview } from '@/features/media/viewer/SavedVideoPreview';
import { useLiveQuery, useSyncStatus } from '@/runtime/SessionProvider';
import { Badge, Banner, Button, Card, ConfirmationCard, EmptyState, fixedColors, Icon, KeyValue, LoadingState, makeStyles, radius, Screen, Section, space, Text, useColors, useLayout } from '@/ui';

/**
 * One file (MOB-ATT-01..08): the photo with its marks, its details and where it is on its way to
 * CCWIS. A file CCWIS has no document for yet can be renamed, recategorised or discarded; a refused
 * or failed file can be sent again; a held file can be sent now in low-bandwidth mode.
 */
export default function AttachmentScreen() {
  const colors = useColors();
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const ctx = useMediaContext();
  const layout = useLayout();
  const status = useSyncStatus();
  const low = status?.lowBandwidth ?? false;

  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [problems, setProblems] = useState<readonly FieldProblem[]>([]);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const q = useLiveQuery(
    async (s) => ({ view: id ? await getAttachmentView(s.db, id, low) : null, categories: await documentCategories(s.db) }),
    ['attachment', 'media_file', 'annotation', 'outbox', 'ref_data'],
    [id, low],
  );
  const view = q.data?.view ?? null;
  const a = view?.attachment;
  const isImage = a?.kind === 'photo';
  const isVideo = a?.kind === 'video';
  const full = useVaultImage(isImage ? a?.id : null, 'full', a?.contentType ?? 'image/jpeg');
  const preview = useVaultImage(!isImage && !isVideo && a?.previewPath ? a.id : null, 'preview');

  if (q.data && !view) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'File' }} />
        <EmptyState icon="file-remove-outline" title="This file is no longer on this device" />
      </Screen>
    );
  }
  if (!view || !a) return (
    <Screen>
      <Stack.Screen options={{ title: 'File' }} />
      {q.error ? <Banner tone="error">The file details could not be opened on this device.</Banner> : <LoadingState />}
    </Screen>
  );

  const mf = view.file;
  const categories = q.data?.categories ?? [];
  const editable = a.state === 'captured' || (a.state === 'attention' && !a.documentId);
  const tz = ctx.timeZone;
  const frameW = layout.width - 2 * layout.gutter;
  const box = fitBox({ width: mf?.width ?? null, height: mf?.height ?? null }, { width: frameW, height: layout.height * 0.6 });
  const ann = view.annotation;
  const annState = annotationStatus(mf);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(actionError(e));
    } finally {
      setBusy(false);
    }
  };

  const startEdit = () => {
    setTitle(a.title);
    setCategory(a.category);
    setProblems([]);
    setEditing(true);
  };

  const saveEdit = () =>
    act(async () => {
      const p = await updateDetails(ctx, a.id, { title, category: category ?? a.category });
      setProblems(p);
      if (!p.length) setEditing(false);
    });

  const discard = () =>
    act(async () => {
      await discardAttachment(ctx, a.id);
      router.back();
    });

  return (
    <Screen scrollKey={`attachment:${id}`}>
      <Stack.Screen options={{ title: kindLabel(a.kind) }} />

      {isImage ? (
        <View style={[styles.photo, { width: box.width, height: box.height }]}>
          {full.uri ? (
            <Image source={{ uri: full.uri }} style={{ width: box.width, height: box.height }} resizeMode="contain" accessibilityLabel={`Photo: ${a.title}`} />
          ) : full.failed ? (
            <Text color={fixedColors.white} center>The photo could not be opened on this device.</Text>
          ) : <LoadingState label="Opening the photo…" />}
          {full.uri && ann ? <MarksLayer shapes={ann.shapes} box={box} /> : null}
        </View>
      ) : isVideo ? (
        <View style={[styles.video, { height: Math.min(frameW * 0.75, layout.height * 0.5) }]}>
          <SavedVideoPreview attachmentId={a.id} contentType={a.contentType} />
        </View>
      ) : preview.uri ? (
        <Image
          source={{ uri: preview.uri }}
          style={[styles.preview, { width: Math.min(frameW, 320), height: Math.min(frameW, 320) * 1.3 }]}
          resizeMode="contain"
          accessibilityLabel={`First page of ${a.title}`}
        />
      ) : (
        <Card>
          <View style={styles.kindCard}>
            <Icon name={kindIcon(a.kind)} size={40} color={colors.primary} />
            <Text>{kindLabel(a.kind)}</Text>
          </View>
        </Card>
      )}

      <Card style={styles.head}>
        <Text variant="heading" style={styles.flex}>
          {a.title}
        </Text>
        <StatusBadge view={view} />
      </Card>

      {error ? <Banner tone="error">{error}</Banner> : null}
      <Banner
        tone={statusTone(view.status)}
        title={view.status.key === 'attention' ? 'Needs attention' : undefined}
        action={
          view.status.key === 'attention' ? (
            <Button kind="secondary" label="Try again" icon="refresh" busy={busy} onPress={() => void act(() => retryAttachment(ctx, a.id))} />
          ) : view.status.key === 'held' ? (
            <Button kind="secondary" label="Send now" icon="upload" busy={busy} onPress={() => void act(() => sendNow(ctx, [a.id]))} />
          ) : undefined
        }
      >
        {view.status.key === 'attention' && view.status.error?.correlationId
          ? `${view.status.label} Reference: ${view.status.error.correlationId}`
          : view.status.label}
      </Banner>

      {isImage ? (
        <Section
          title="Marks, label and comment"
          action={<Button kind="secondary" icon="draw" label={ann ? 'Edit marks' : 'Add marks'} onPress={() => router.push(routes.annotate(a.id) as Href)} />}
        >
          <Card>
            {ann ? (
              <View style={styles.gap}>
                <KeyValue label="Marks" value={ann.shapes.length ? String(ann.shapes.length) : 'None'} />
                <KeyValue label="Label" value={ann.label ?? 'None'} />
                <KeyValue label="Comment" value={ann.comment ?? 'None'} />
                {annState ? (
                  <View style={styles.row}>
                    <Badge label={annState.short} tone={annState.tone} />
                  </View>
                ) : null}
                {annState ? <Text variant="small" muted>{annState.label}</Text> : null}
              </View>
            ) : (
              <Text muted>The original photo never changes. Marks, a label and a comment are kept beside it.</Text>
            )}
          </Card>
        </Section>
      ) : null}

      <Section
        title="Details"
        action={editable && !editing ? <Button kind="quiet" icon="pencil-outline" label="Edit" onPress={startEdit} /> : undefined}
      >
        <Card>
          {editing ? (
            <View style={styles.gap}>
              <DetailsForm
                title={title}
                onTitle={setTitle}
                category={category}
                onCategory={setCategory}
                categories={categories.some((c) => c.key === a.category) ? categories : [...categories, { key: a.category, label: categoryText(a.category) }]}
                problems={problems}
              />
              <View style={styles.actions}>
                <Button label="Save" busy={busy} block onPress={() => void saveEdit()} />
                <Button kind="secondary" label="Cancel" block onPress={() => setEditing(false)} disabled={busy} />
              </View>
            </View>
          ) : (
            <View>
              <KeyValue label="Category" value={categories.find((c) => c.key === a.category)?.label ?? categoryText(a.category)} />
              <KeyValue label="Belongs to" value={ownerLabel(a.ownerType)} />
              <KeyValue label="Type" value={kindLabel(a.kind)} />
              <KeyValue label="Size" value={formatSize(a.sizeBytes)} />
              <KeyValue label="Captured" value={formatDateTime(Date.parse(a.capturedAt), tz)} />
              {mf?.width && mf.height ? <KeyValue label="Pixels" value={`${mf.width} × ${mf.height}`} /> : null}
              {mf?.durationMs ? <KeyValue label="Length" value={formatDuration(mf.durationMs)} /> : null}
              {mf?.pageCount ? <KeyValue label="Pages" value={String(mf.pageCount)} /> : null}
              {mf?.convertedFrom ? <KeyValue label="Converted" value="From HEIC to JPEG" /> : null}
              <KeyValue label="SHA-256" value={a.sha256} />
            </View>
          )}
        </Card>
      </Section>

      {editable ? (
        <Section>
          {confirmDiscard ? (
            <ConfirmationCard
              title="Discard this file?"
              description="It is deleted from this device. CCWIS never received it."
              cancelLabel="Keep it"
              confirmLabel="Discard"
              busy={busy}
              cancelDisabled={busy}
              onCancel={() => setConfirmDiscard(false)}
              onConfirm={() => void discard()}
            />
          ) : (
            <Button kind="danger-outline" icon="delete-outline" label="Discard this file" block disabled={busy} onPress={() => setConfirmDiscard(true)} />
          )}
        </Section>
      ) : null}
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  flex: { flex: 1 },
  gap: { gap: space.sm },
  row: { flexDirection: 'row' },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' },
  actions: { gap: space.sm, paddingTop: space.xs },
  photo: { alignSelf: 'center', alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' },
  video: { backgroundColor: '#000', borderRadius: radius.lg, overflow: 'hidden' },
  preview: { alignSelf: 'center', backgroundColor: colors.surface },
  kindCard: { alignItems: 'center', gap: space.sm, paddingVertical: space.lg },
}));
