import { useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { routes } from '@/features/routes';
import { documentCategories, listCaseAttachments, listOwnerAttachments, sendNow, MediaInputError, type AttachmentView } from '@/features/media/api';
import { pickFile, scanPaper, type CaptureResult } from '@/features/media/device/capture';
import { DEFAULT_CATEGORY, type FieldProblem } from '@/features/media/rules';
import { AUDIO_RECORDING_ENABLED } from '@/features/media/ui/flags';
import { captureTarget, detailsProblems, parseTarget } from '@/features/media/ui/format';
import { useMediaContext } from '@/features/media/ui/hooks';
import { DetailsForm, FileRow } from '@/features/media/ui/parts';
import { useLiveQuery, useSyncStatus } from '@/runtime/SessionProvider';
import { plural } from '@/screens/format';
import { Banner, Button, Card, EmptyState, FormSection, Icon, ListGroup, LoadingState, makeStyles, Screen, Section, space, Text, useColors } from '@/ui';

const TABLES = ['attachment', 'media_file', 'annotation', 'outbox', 'ref_data'];

/**
 * Photos and files of one record (MOB-ATT-01, -02, -05, -08): a contact note, the case, a person, or
 * another feature's record such as a body-diagram mark. Files are sealed in the app's encrypted vault
 * and never reach the photo library or shared storage. Works offline.
 */
export default function MediaListScreen() {
  const colors = useColors();
  const styles = useStyles();
  const params = useLocalSearchParams();
  const target = parseTarget(params);
  const router = useRouter();
  const { fontScale } = useWindowDimensions();
  const actionStyle = [styles.action, { flexBasis: 168 * fontScale }];
  const ctx = useMediaContext();
  const status = useSyncStatus();
  const low = status?.lowBandwidth ?? false;

  const [panel, setPanel] = useState<'scan' | 'file' | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [problems, setProblems] = useState<readonly FieldProblem[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'error' | 'warning' | 'success'; text: string } | null>(null);

  const key = target ? `${target.kind}:${target.caseId}:${target.ownerType}:${target.ownerId}` : '';
  const q = useLiveQuery(
    async (s) => {
      if (!target) return null;
      const own = await listOwnerAttachments(s.db, { type: target.ownerType, id: target.ownerId }, low);
      // On the case: also the files on its notes, people and marks, to open (MOB-ATT-02).
      const others =
        target.ownerType === 'case'
          ? (await listCaseAttachments(s.db, { kind: target.kind, id: target.caseId }, low)).filter(
              (v) => !(v.attachment.ownerType === target.ownerType && v.attachment.ownerId === target.ownerId),
            )
          : [];
      return { own, others, categories: await documentCategories(s.db) };
    },
    TABLES,
    [key, low],
  );

  if (!target) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Photos and files' }} />
        <EmptyState icon="link-variant-off" title="This link is incomplete">
          Go back and open the record again.
        </EmptyState>
      </Screen>
    );
  }

  const data = q.data;
  const categories = data?.categories ?? [];
  const chosen = category ?? (categories.some((c) => c.key === DEFAULT_CATEGORY) ? DEFAULT_CATEGORY : (categories[0]?.key ?? null));
  const all: AttachmentView[] = data ? [...data.own, ...data.others] : [];
  const held = all.filter((v) => v.status.key === 'held');
  const attention = all.filter((v) => v.status.key === 'attention');
  const heading = target.label ?? (target.ownerType === 'case' ? 'Case files' : 'Photos and files');

  const open = (href: string) => router.push(href as Href);
  const openPanel = (p: 'scan' | 'file') => {
    setPanel(p);
    setTitle('');
    setProblems([]);
    setNote(null);
  };

  const report = (r: CaptureResult) => {
    if (r.ok) {
      setPanel(null);
      setNote({ tone: 'success', text: 'Saved in this app. It sends when CCWIS is reachable.' });
    } else if (r.reason !== 'cancelled') setNote({ tone: r.reason === 'unavailable' ? 'warning' : 'error', text: r.message });
  };

  const run = async () => {
    const t = title.trim();
    // A scan needs its title first; a picked file can take the file's name.
    const pre = detailsProblems(panel === 'scan' ? t : t || 'File', chosen);
    setProblems(pre);
    if (pre.length || !chosen) return;
    setBusy(true);
    setNote(null);
    try {
      const base = captureTarget(target, { category: chosen, title: t });
      report(panel === 'scan' ? await scanPaper(ctx, base) : await pickFile(ctx, { ...base, title: t || undefined }));
    } catch (e) {
      if (e instanceof MediaInputError) setProblems(e.problems);
      else setNote({ tone: 'error', text: 'The file could not be saved. Try again.' });
    } finally {
      setBusy(false);
    }
  };

  const sendHeld = async () => {
    setBusy(true);
    try {
      await sendNow(ctx, held.map((v) => v.attachment.id));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scrollKey={q.data ? `files:${key}` : undefined}>
      <Stack.Screen options={{ title: heading }} />
      <Card style={styles.privacy}>
        <Icon name="lock-outline" color={colors.primary} />
        <Text variant="small" muted style={styles.privacyText}>
          Files stay encrypted inside this app. They never go to the photo library or shared storage.
        </Text>
      </Card>

      {note ? <Banner tone={note.tone}>{note.text}</Banner> : null}
      {q.error ? <Banner tone="error">{`Could not read the files on this device. ${q.error.message}`}</Banner> : null}
      {held.length ? (
        <Banner
          tone="warning"
          title="Low-bandwidth mode is on"
          action={<Button kind="secondary" label="Send now" icon="upload" busy={busy} onPress={() => void sendHeld()} />}
        >
          {`${plural(held.length, 'photo or recording', 'photos and recordings')} will wait for a better connection. Text is sent first.`}
        </Banner>
      ) : null}
      {attention.length ? (
        <Banner tone="error" title={`${plural(attention.length, 'file needs', 'files need')} attention`}>
          Open a file to see what CCWIS said and try again.
        </Banner>
      ) : null}

      <Section title="Add">
        <View style={styles.actions}>
          <Button
            icon="camera-outline"
            label="Take a photo"
            style={actionStyle}
            onPress={() => open(routes.mediaCamera({ ...target, mode: 'photo' }))}
            disabled={busy}
          />
          <Button
            kind="secondary"
            icon="video-outline"
            label="Record a video"
            style={actionStyle}
            onPress={() => open(routes.mediaCamera({ ...target, mode: 'video' }))}
            disabled={busy}
          />
          <Button kind="secondary" icon="file-document-outline" label="Scan paper" style={actionStyle} onPress={() => openPanel('scan')} disabled={busy} />
          <Button kind="secondary" icon="paperclip" label="Attach a file" style={actionStyle} onPress={() => openPanel('file')} disabled={busy} />
          {AUDIO_RECORDING_ENABLED ? (
            <Button kind="secondary" icon="microphone-outline" label="Record audio" style={actionStyle} onPress={() => open(routes.mediaAudio(target))} disabled={busy} />
          ) : null}
        </View>
      </Section>

      {panel ? (
        <FormSection title={panel === 'scan' ? 'Scan paper to PDF' : 'Attach a file'}>
          <Text muted>
            {panel === 'scan'
              ? 'The scanner finds the page edges. Add each page, then save.'
              : 'Photos, PDF and Word files up to 25 MB. Leave the title empty to use the file name.'}
          </Text>
          <DetailsForm
            title={title}
            onTitle={setTitle}
            category={chosen}
            onCategory={setCategory}
            categories={categories}
            problems={problems}
          />
          <View style={styles.panelActions}>
            <Button
              icon={panel === 'scan' ? 'scanner' : 'folder-open-outline'}
              label={panel === 'scan' ? 'Start scanning' : 'Choose a file'}
              busy={busy}
              block
              onPress={() => void run()}
            />
            <Button kind="secondary" label="Cancel" onPress={() => setPanel(null)} disabled={busy} block />
          </View>
        </FormSection>
      ) : null}

      {q.loading ? <LoadingState /> : data ? (
        <Section title={`Files (${data.own.length})`}>
          {data.own.length === 0 ? (
            <EmptyState icon="image-multiple-outline" title="No files yet">
              Take a photo, scan paper or attach a file.
            </EmptyState>
          ) : (
            <ListGroup>
              {data.own.map((v, i) => (
                <FileRow key={v.attachment.id} view={v} onPress={() => open(routes.attachment(v.attachment.id))} last={i === data.own.length - 1} />
              ))}
            </ListGroup>
          )}
        </Section>
      ) : null}

      {data && data.others.length ? (
        <Section title={`On notes and other records (${data.others.length})`}>
          <ListGroup>
            {data.others.map((v, i) => (
              <FileRow key={v.attachment.id} view={v} onPress={() => open(routes.attachment(v.attachment.id))} last={i === data.others.length - 1} />
            ))}
          </ListGroup>
        </Section>
      ) : null}
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  panelActions: { gap: space.sm },
  action: { flexGrow: 1, flexBasis: 136, minHeight: 52 },
  privacy: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: colors.surfaceMuted },
  privacyText: { flex: 1 },
}));
