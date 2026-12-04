import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import type { CaseKind } from '@/core/api/types';
import type { ErrorDetail, FormResponse } from '@/core/shared';
import { useAppSession, useLiveQuery } from '@/runtime/SessionProvider';
import { Badge, Banner, Button, Card, ConfirmationCard, EmptyState, FormSection, KeyValue, LoadingState, makeStyles, Screen, Section, space, Text } from '@/ui';
import { dateTimeText } from '@/screens/format';
import {
  CONFLICT_MESSAGE,
  discardDeviceDraft,
  keepMyChanges,
  openAssessment,
  saveAnswers,
  saveDraftToCcwis,
  submitAssessment,
  takeCcwisCopy,
  type SendResult,
} from '../assessments/service';
import { MESSAGES } from '../assessments/rules';
import { SingleChoice } from '../ui/Choice';
import { FormRenderer } from '../ui/FormRenderer';
import type { AssessmentSignatureRequest } from '../ui/AssessmentSignature';
import { assessmentBadge } from './status';

const SAVE_DELAY_MS = 400;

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
}: {
  kind: CaseKind;
  caseId: string;
  id: string;
  onSign: (request: AssessmentSignatureRequest) => void;
}) {
  const styles = useStyles();
  const s = useAppSession();
  const router = useRouter();
  const q = useLiveQuery(({ ctx }) => openAssessment(ctx, kind, caseId, id), ['assessment', 'outbox', 'case_record', 'form_definition', 'ref_data'], [kind, caseId, id]);
  const [answers, setAnswers] = useState<FormResponse | null>(null);
  const [errors, setErrors] = useState<ErrorDetail[]>([]);
  const [message, setMessage] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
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

  const change = (next: FormResponse, picked?: string | null) => {
    setAnswers(next);
    setMessage(null);
    if (picked !== undefined) setChild(picked);
    const chosen = picked !== undefined ? picked : child;
    pending.current = { answers: next, ...(chosen !== undefined ? { child: chosen } : {}) };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
  };

  const act = async (fn: () => Promise<SendResult>, ok: string) => {
    setBusy(true);
    try {
      await flush();
      const r = await fn();
      if (r.ok) {
        setErrors([]);
        setMessage({ tone: 'success', text: ok });
      } else {
        setErrors(r.errors);
        setMessage({ tone: 'error', text: r.reason === 'invalid' ? MESSAGES.checkAnswers : (r.errors[0]?.message ?? 'This could not be sent.') });
      }
    } finally {
      setBusy(false);
    }
  };

  const conflict = data.attentionReason === 'conflict';
  const childError = shownErrors.find((e) => e.field === 'childPersonId')?.message ?? null;
  const fieldErrors = shownErrors.filter((e) => e.field !== 'childPersonId');

  return (
    <Screen scrollKey={`assessment:${kind}:${caseId}:${id}`}>
      <Card style={styles.summary}>
        <Text variant="title">{record.label}</Text>
        <Badge label={badge.label} tone={badge.tone} />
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
      {data.status === 'attention' ? (
        <Banner
          tone="error"
          title={conflict ? CONFLICT_MESSAGE : 'CCWIS did not accept this'}
          action={
            conflict ? (
              <View style={styles.actions}>
                <Button kind="secondary" label="Keep my changes" block disabled={busy} onPress={() => void keepMyChanges(s.ctx, id).then(() => setMessage({ tone: 'info', text: 'Your answers now apply to CCWIS’s latest version. Save or submit again.' }))} />
                <Button kind="quiet" label="Take CCWIS’s copy" block disabled={busy} onPress={() => void takeCcwisCopy(s.ctx, id).then(() => setAnswers(null))} />
              </View>
            ) : undefined
          }
        >
          {(record.errors ?? []).map((e) => e.message).join('\n') || 'Fix the answers and send it again.'}
        </Banner>
      ) : null}
      {!editable && data.status !== 'sending' ? <Banner tone="info">This assessment is read-only on the device.</Banner> : null}
      {message ? <Banner tone={message.tone}>{message.text}</Banner> : null}

      {data.perChild ? (
        <FormSection title="Child">
          <SingleChoice
            label="The child this assessment is for"
            required
            readOnly={!editable}
            error={childError}
            clearable={false}
            options={(data.options['case.children'] ?? []).filter((o) => data.children.includes(o.key))}
            value={child !== undefined ? child : record.childPersonId}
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
          <Text variant="small" muted>
            Your answers are saved on this device as you go.
          </Text>
          <View style={styles.actions}>
            <Button
              kind="secondary"
              icon="content-save-outline"
              label="Save as a draft in CCWIS"
              block
              busy={busy}
              onPress={() => void act(() => saveDraftToCcwis(s.ctx, id), 'Saved. The draft is sent to CCWIS at the next sync.')}
            />
            <Button
              icon="send"
              label={data.noApproval ? 'Complete the assessment' : 'Submit for approval'}
              block
              busy={busy}
              onPress={() =>
                void act(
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
            <Button kind="quiet" icon="delete-outline" label="Delete this draft" onPress={() => setConfirmDiscard(true)} />
          )}
        </Section>
      ) : null}
      {!data.definition.sections.length ? <EmptyState title="This form has no questions" /> : null}
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  summary: { gap: space.md, backgroundColor: colors.infoLight, borderColor: colors.infoBorder },
  metadata: { borderTopColor: colors.infoBorder, borderTopWidth: 1, paddingTop: space.md, gap: space.xs },
  actions: { gap: space.sm },
}));
