import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useDictation } from '@/features/visits/hooks';
import { appendDictated } from '@/features/visits/speech/append';
import { DictationButton } from '@/features/visits/ui/DictationButton';
import { useAppSession, useSyncStatus } from '@/runtime/SessionProvider';
import { dateTimeText } from '@/screens/format';
import { Badge, Banner, Button, Card, EmptyState, Field, FormSection, KeyValue, LoadingState, makeStyles, Screen, space, Text } from '@/ui';
import { canDecideApprovals, decide, decisionState, openItem, type DecideResult, type InboxItem } from '../approvals/service';
import { urgencyBadge } from './ApprovalsScreen';

/**
 * MOB-APPR-02: one item, read-only, then Approve, or Return with a note. Both are online calls to
 * CCWIS with the item's version; offline the buttons are disabled with the reason shown.
 */
export function ApprovalScreen({ id }: { id: string }) {
  const styles = useStyles();
  const s = useAppSession();
  const router = useRouter();
  const status = useSyncStatus();
  const [item, setItem] = useState<InboxItem | null | undefined>(undefined);
  const [permitted, setPermitted] = useState(false);
  const [note, setNote] = useState('');
  // MOB-VIS-05: talk-to-text into the note to the worker.
  const { dictation, state: dictationState } = useDictation();
  const [busy, setBusy] = useState<'approve' | 'return' | null>(null);
  const [failure, setFailure] = useState<(DecideResult & { ok: false }) | null>(null);
  const [done, setDone] = useState<'approve' | 'return' | null>(null);

  useEffect(() => {
    let live = true;
    // Opening the item is audited once (TA652), so this is not a live query.
    void Promise.all([openItem(s.ctx, id), canDecideApprovals(s.ctx)]).then(([i, p]) => {
      if (!live) return;
      setItem(i);
      setPermitted(p);
    });
    return () => {
      live = false;
    };
  }, [s, id]);

  if (item === undefined) return <Screen><LoadingState /></Screen>;
  if (done)
    return (
      <Screen>
        <Banner tone="success" title={done === 'approve' ? 'Approved' : 'Returned to the worker'}>
          CCWIS recorded your decision.
        </Banner>
        <Button label="Back to approvals" onPress={() => router.back()} />
      </Screen>
    );
  if (!item)
    return (
      <Screen>
        <EmptyState icon="check-all" title="This item is no longer waiting for you">
          {failure?.message ?? 'It was decided or withdrawn.'}
        </EmptyState>
        <Button label="Back to approvals" onPress={() => router.back()} />
      </Screen>
    );

  const online = status?.reachability === 'online';
  const state = decisionState(item, online, permitted);
  const u = urgencyBadge(item);
  const noteError = failure?.errors.find((e) => e.field === 'note')?.message ?? null;

  const run = async (decision: 'approve' | 'return') => {
    setBusy(decision);
    setFailure(null);
    const r = await decide(s.ctx, s.api, id, decision, note.trim() ? note : undefined);
    setBusy(null);
    if (r.ok) setDone(decision);
    else {
      setFailure(r);
      if (r.reason === 'gone') setItem(null);
    }
  };

  return (
    <Screen>
      <Card>
        <View style={styles.head}>
          <Text variant="title">{item.title}</Text>
          {u ? <Badge label={u.label} tone={u.tone} /> : null}
          <Text>{item.summary}</Text>
        </View>
        {item.submittedByName ? <KeyValue label="Submitted by" value={item.submittedByName} /> : null}
        <KeyValue label="Submitted" value={dateTimeText(item.submittedAt, s.ctx.timeZone)} />
        {item.within ? <KeyValue label="Why it is urgent" value={item.within.reason} /> : null}
        {item.decideBy ? <KeyValue label="Decide by" value={dateTimeText(item.decideBy, s.ctx.timeZone)} /> : null}
        {item.ownSubmission ? <KeyValue label="Submitted by you" value="Yes" /> : null}
      </Card>
      {failure ? (
        <Banner tone="error" title={failure.message}>
          {failure.correlationId ? `Reference ${failure.correlationId}` : undefined}
        </Banner>
      ) : null}
      <FormSection title="Your decision">
        <Field
          label="Note to the worker"
          hint="Needed to return it: say what needs to change."
          value={note}
          onChangeText={setNote}
          error={noteError}
          multiline
          maxLength={2000}
          style={styles.note}
          textAlignVertical="top"
        />
        <DictationButton
          dictation={dictation}
          state={dictationState}
          field="approval-note"
          label="Note to the worker"
          onHeard={(t) => setNote((cur) => appendDictated(cur, t).slice(0, 2000))}
        />
        {!state.approve.enabled && state.approve.reason ? <Text variant="small" muted>{state.approve.reason}</Text> : null}
        <View style={styles.actions}>
          <Button icon="check" label="Approve" block busy={busy === 'approve'} disabled={!state.approve.enabled || busy !== null} hint={state.approve.reason ?? undefined} onPress={() => void run('approve')} />
          <Button
            kind="secondary"
            icon="undo"
            label="Return to the worker"
            block
            busy={busy === 'return'}
            disabled={!state.return.enabled || busy !== null}
            hint={state.return.reason ?? undefined}
            onPress={() => void run('return')}
          />
        </View>
      </FormSection>
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  head: { gap: space.sm, borderBottomWidth: 1, borderBottomColor: colors.divider, paddingBottom: space.md },
  actions: { gap: space.sm },
  note: { minHeight: 120 },
}));
