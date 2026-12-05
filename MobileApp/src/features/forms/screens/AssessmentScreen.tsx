import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import type { CaseKind } from '@/core/api/types';
import type { ErrorDetail, FormResponse } from '@/core/shared';
import { useAppSession, useLiveQuery } from '@/runtime/SessionProvider';
import { Badge, Banner, Button, Card, ConfirmationCard, EmptyState, FormSection, Icon, KeyValue, LoadingState, makeStyles, radius, Screen, Section, space, Text, useColors } from '@/ui';
import { dateTimeText } from '@/screens/format';
import {
  discardDeviceDraft,
  keepMyChanges,
  openAssessment,
  saveAnswers,
  saveDraftToCcwis,
  submitAssessment,
  takeCcwisCopy,
  type SendResult,
} from '../assessments/service';
import { MESSAGES, sameAnswers } from '../assessments/rules';
import { SingleChoice } from '../ui/Choice';
import { FormRenderer } from '../ui/FormRenderer';
import type { AssessmentSignatureRequest } from '../ui/AssessmentSignature';
import { assessmentBadge } from './status';

const SAVE_DELAY_MS = 400;
type SendAction = 'draft' | 'submit';
type ConflictAction = 'keep' | 'take';
type DraftSnapshot = { answers: FormResponse; childPersonId: string | null };

/**
 * MOB-FORM-01, MOB-FORM-02: one assessment. Every change is written to the encrypted store at once
 * (debounced while typing); "Save as a draft in CCWIS" and "Submit for approval" queue the command for
 * the sync engine, so both work offline. CCWIS's form engine checks the answers here and again at sync.
 */
export function AssessmentScreen({
  kind,
  caseId,
  id,
  onSign,
  resolveConflict = false,
}: {
  kind: CaseKind;
  caseId: string;
  id: string;
  onSign: (request: AssessmentSignatureRequest) => void;
  resolveConflict?: boolean;
}) {
  const colors = useColors();
  const styles = useStyles();
  const s = useAppSession();
  const router = useRouter();
  const q = useLiveQuery(({ ctx }) => openAssessment(ctx, kind, caseId, id), ['assessment', 'outbox', 'case_record', 'form_definition', 'ref_data'], [kind, caseId, id]);
  const [answers, setAnswers] = useState<FormResponse | null>(null);
  const [errors, setErrors] = useState<ErrorDetail[]>([]);
  const [message, setMessage] = useState<{ tone: 'success' | 'error' | 'info'; text: string; savedDraft?: DraftSnapshot } | null>(null);
  const [activeAction, setActiveAction] = useState<SendAction | ConflictAction | null>(null);
  const [conflictError, setConflictError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  /** The child chosen on this screen and not yet in the store (undefined: the stored one). */
  const [child, setChild] = useState<string | null | undefined>(undefined);
  const pending = useRef<{ answers: FormResponse; child?: string | null } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const data = q.data;

  // The store's answers, unless the worker has unsaved typing in progress.
  useEffect(() => {
    if (data && !pending.current) setAnswers(data.record.answers);
  }, [data]);

  const flush = async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const p = pending.current;
    if (!p) return;
    await saveAnswers(s.ctx, id, p.answers, p.child !== undefined ? { childPersonId: p.child } : {});
    pending.current = null;
  };

  useEffect(
    () => () => {
      void flush();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id],
  );

  if (q.error) {
    const missing = q.error.message === 'FORM_NOT_ON_DEVICE';
    return (
      <Screen>
        <Banner tone="error">
          {missing ? 'This form is not on the device yet. Sync when CCWIS is reachable, then open it again.' : `Could not open the assessment. ${q.error.message}`}
        </Banner>
      </Screen>
    );
  }
  if (!data || !answers) return <Screen><LoadingState /></Screen>;

  const { record, editable } = data;
  const badge = assessmentBadge(data.status, record.serverVersion === null);
  const shownErrors = errors.length ? errors : data.status === 'attention' ? (record.errors ?? []) : [];
  const busy = activeAction !== null;
  const currentDraft = { answers, childPersonId: child !== undefined ? child : record.childPersonId };
  const matchesDraft = (draft?: DraftSnapshot) =>
    !!draft && draft.childPersonId === currentDraft.childPersonId && sameAnswers(draft.answers, currentDraft.answers);
  const draftSaved = data.status !== 'attention' && (
    matchesDraft(message?.savedDraft) ||
    ((record.state === 'synced' || record.state === 'queued') && matchesDraft(record))
  );
  const sendMessage = editable && message?.tone !== 'info' ? message : null;

  const change = (next: FormResponse, picked?: string | null) => {
    setAnswers(next);
    setMessage(null);
    if (picked !== undefined) setChild(picked);
    const chosen = picked !== undefined ? picked : child;
    pending.current = { answers: next, ...(chosen !== undefined ? { child: chosen } : {}) };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
  };

  const act = async (action: SendAction, fn: () => Promise<SendResult>, ok: string) => {
    if (busy || (action === 'draft' && draftSaved)) return;
    setActiveAction(action);
    setMessage(null);
    try {
      await flush();
      const r = await fn();
      if (r.ok) {
        setErrors([]);
        setMessage({ tone: 'success', text: ok, ...(action === 'draft' ? { savedDraft: currentDraft } : {}) });
      } else {
        setErrors(r.errors);
        setMessage({ tone: 'error', text: r.reason === 'invalid' ? MESSAGES.checkAnswers : (r.errors[0]?.message ?? 'This could not be sent.') });
      }
    } finally {
      setActiveAction(null);
    }
  };

  const conflict = data.attentionReason === 'conflict';
  const chooseVersion = async (action: ConflictAction) => {
    if (busy) return;
    setActiveAction(action);
    setConflictError(null);
    try {
      await flush();
      if (action === 'keep') {
        await keepMyChanges(s.ctx, id);
        setMessage({ tone: 'info', text: 'Your changes were kept. Review the assessment before saving or submitting again.' });
      } else {
        await takeCcwisCopy(s.ctx, id);
        setChild(undefined);
        setMessage({ tone: 'info', text: 'You’re viewing the version from CCWIS.' });
      }
      setErrors([]);
    } catch {
      setConflictError('This version could not be selected. Sync and try again.');
    } finally {
      setActiveAction(null);
    }
  };
  const childError = shownErrors.find((e) => e.field === 'childPersonId')?.message ?? null;
  const fieldErrors = shownErrors.filter((e) => e.field !== 'childPersonId');

  return (
    <Screen scrollKey={resolveConflict ? undefined : `assessment:${kind}:${caseId}:${id}`}>
      <Card style={styles.summary}>
        <View style={styles.summaryHeader}>
          <View style={styles.summaryIcon}>
            <Icon name="clipboard-text-outline" color={colors.primary} size={24} />
          </View>
          <View style={styles.summaryTitle}>
            <Text variant="title" accessibilityRole="header">{record.label}</Text>
            <Badge label={badge.label} tone={badge.tone} />
          </View>
        </View>
        <View style={styles.metadata}>
          <KeyValue label="Started" value={dateTimeText(record.createdAt, s.ctx.timeZone)} />
          {record.submittedAt ? <KeyValue label="Submitted" value={dateTimeText(record.submittedAt, s.ctx.timeZone)} /> : null}
          {record.result ? <KeyValue label="Result" value={record.result} /> : null}
        </View>
      </Card>

      {record.serverStatus === 'returned' && record.decisionNote ? (
        <Banner tone="warning" title="Returned by the supervisor">
          {record.decisionNote}
        </Banner>
      ) : null}
      {data.status === 'sending' ? <Banner tone="info">Saved on this device. It is sent to CCWIS at the next sync.</Banner> : null}
      {conflict ? (
        <Card style={styles.conflictCard}>
          <View style={styles.summaryHeader}>
            <View style={styles.conflictIcon}>
              <Icon name="call-split" color={colors.warningDark} size={24} />
            </View>
            <View style={styles.summaryTitle}>
              <Text variant="subheading" accessibilityRole="header">Choose a version</Text>
              <Text variant="small" muted>
                This assessment changed in CCWIS. Taking the CCWIS copy replaces your unsent edits.
              </Text>
            </View>
          </View>
          {conflictError ? <Banner tone="error">{conflictError}</Banner> : null}
          <View style={styles.actions}>
            <Button
              icon="pencil-outline"
              label="Keep my changes"
              block
              style={styles.sendButton}
              disabled={busy}
              busy={activeAction === 'keep'}
              onPress={() => void chooseVersion('keep')}
            />
            <Button
              kind="secondary"
              icon="cloud-download-outline"
              label="Take CCWIS’s copy"
              block
              style={styles.sendButton}
              disabled={busy}
              busy={activeAction === 'take'}
              onPress={() => void chooseVersion('take')}
            />
          </View>
        </Card>
      ) : data.status === 'attention' ? (
        <Banner tone="error" title="CCWIS did not accept this">
          {(record.errors ?? []).map((e) => e.message).join('\n') || 'Fix the answers and send it again.'}
        </Banner>
      ) : null}
      {!editable && data.status !== 'sending' ? <Banner tone="info">This assessment is read-only on the device.</Banner> : null}
      {message && !sendMessage ? <Banner tone={message.tone}>{message.text}</Banner> : null}

      {data.perChild ? (
        <FormSection title="Child">
          <SingleChoice
            label="The child this assessment is for"
            required
            readOnly={!editable}
            error={childError}
            clearable={false}
            options={(data.options['case.children'] ?? []).filter((o) => data.children.includes(o.key))}
            value={currentDraft.childPersonId}
            onChange={(v) => change(answers, v)}
          />
        </FormSection>
      ) : null}

      <FormRenderer
        definition={data.definition}
        answers={answers}
        onChange={(next) => change(next)}
        onSign={onSign}
        readOnly={!editable}
        errors={fieldErrors}
        options={data.options}
        attributes={data.context.attributes}
        timeZone={s.ctx.timeZone}
      />

      {editable ? (
        <FormSection title="Send">
          {sendMessage ? <Banner tone={sendMessage.tone}>{sendMessage.text}</Banner> : (
            <View style={styles.saveNote}>
              <Icon name={draftSaved ? 'check-circle-outline' : 'content-save-outline'} color={colors.primary} size={18} />
              <Text variant="small" muted style={styles.saveNoteText}>
                {draftSaved ? 'Draft saved. Edit the assessment to save it again.' : 'Your answers are saved on this device as you go.'}
              </Text>
            </View>
          )}
          <View style={styles.actions}>
            <Button
              kind="secondary"
              icon="content-save-outline"
              label="Save as a draft in CCWIS"
              block
              style={styles.sendButton}
              busy={activeAction === 'draft'}
              disabled={busy || draftSaved || conflict}
              onPress={() => void act('draft', () => saveDraftToCcwis(s.ctx, id), 'Saved. The draft is sent to CCWIS at the next sync.')}
            />
            <Button
              icon="send"
              label={data.noApproval ? 'Complete the assessment' : 'Submit for approval'}
              block
              style={styles.sendButton}
              busy={activeAction === 'submit'}
              disabled={busy || conflict}
              onPress={() =>
                void act(
                  'submit',
                  () => submitAssessment(s.ctx, id),
                  data.noApproval ? 'Completed. It is sent to CCWIS at the next sync.' : 'Submitted. It reaches your supervisor at the next sync.',
                )
              }
            />
          </View>
        </FormSection>
      ) : null}

      {editable && record.serverVersion === null && record.origin === 'device' ? (
        <Section>
          {confirmDiscard ? (
            <ConfirmationCard
              title="Delete this draft from the device?"
              description="CCWIS never received it, so it cannot be recovered."
              cancelLabel="Keep it"
              confirmLabel="Delete the draft"
              onCancel={() => setConfirmDiscard(false)}
              onConfirm={() => void discardDeviceDraft(s.ctx, id).then(() => router.back())}
            />
          ) : (
            <Button kind="danger-outline" icon="delete-outline" label="Delete this draft" block onPress={() => setConfirmDiscard(true)} />
          )}
        </Section>
      ) : null}
      {!data.definition.sections.length ? <EmptyState title="This form has no questions" /> : null}
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  summary: { gap: space.md },
  summaryHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  summaryIcon: { width: 44, height: 44, borderRadius: radius.lg, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  summaryTitle: { flex: 1, gap: space.xs },
  conflictCard: { gap: space.md, borderColor: colors.warningBorder },
  conflictIcon: { width: 44, height: 44, borderRadius: radius.lg, backgroundColor: colors.warningLight, alignItems: 'center', justifyContent: 'center' },
  metadata: { borderTopColor: colors.divider, borderTopWidth: 1, paddingTop: space.md, gap: space.xs },
  saveNote: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderRadius: radius.md, backgroundColor: colors.surfaceMuted, padding: space.md },
  saveNoteText: { flex: 1 },
  actions: { gap: space.sm },
  sendButton: { minHeight: 48 },
}));
