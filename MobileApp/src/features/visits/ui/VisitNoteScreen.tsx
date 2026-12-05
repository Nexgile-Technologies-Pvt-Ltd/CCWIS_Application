import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import type { CaseKind } from '@/core/api/types';
import { formatDate, formatDateTime, formatTime } from '@/core/util/time';
import { routes } from '@/features/routes';
import { recordViewed } from '@/services/audit';
import type { ServiceContext } from '@/services/context';
import { Badge, Banner, Button, Card, ConfirmationCard, DateTimeField, Field, FormSection, KeyValue, LoadingState, makeStyles, Screen, Section, space, Text, Toggle, useColors, useLayout } from '@/ui';
import { CPS_FUTURE_SLACK_MS, MESSAGES, richNoteToText } from '@/core/domain/contact-note-rules';
import { useDictation, useReadAloud, useVisitForm } from '../hooks';
import {
  extrasFor,
  isBlank,
  isRequired,
  labelOf,
  MAX_OTHER_PERSONS,
  OTHER_NAME_MAX,
  OTHER_ROLE_MAX,
  personOptions,
  purposeOptions,
  sourceOf,
  type PersonOption,
} from '../form-model';
import { FIELD_LABELS, hoursMinutes, minutesBetween, TEXT, type FormField } from '../labels';
import { noteSpeechText } from '../read-aloud/speech-text';
import type { Dictation, DictationState } from '../speech/dictation';
import { ATTENTION_MESSAGES, type VisitForm, type VisitFormState } from '../visit-form';
import { CheckRow, FieldGroup, RadioRow } from './Choice';
import { DictationButton } from './DictationButton';
import { NoteLinks } from './NoteLinks';
import { OptionPicker } from './OptionPicker';
import { ReadAloudButton } from './ReadAloudButton';

export interface VisitNoteScreenProps {
  ctx: ServiceContext;
  id: string;
  /** The screen's title for the header ("Add notes", "Edit notes", "View notes"). */
  onTitle?(title: string): void;
  /** MOB-SYNC-05: the sync center's side-by-side choice for this note. */
  onOpenConflict?(conflictId: string): void;
  /** The draft was deleted; leave the screen. */
  onDiscarded?(): void;
  /** Opens another feature's screen for this note (photos and files, body diagram). */
  onOpen?(href: string): void;
}

/**
 * The visit note (MOB-VIS-01..07, 09): the CCWIS contact-note form on the phone, then the submitted
 * note for review, correction inside the edit window, or an addendum after it. Phone: one column.
 * Tablet: the case on the left and the form on the right (functional spec §2).
 */
export function VisitNoteScreen({ ctx, id, onTitle, onOpenConflict, onDiscarded, onOpen }: VisitNoteScreenProps) {
  const styles = useStyles();
  const { form, state } = useVisitForm(ctx, id);
  const { dictation, state: dictationState } = useDictation();
  const { reader, state: readState } = useReadAloud();
  const layout = useLayout();
  const { fontScale } = useWindowDimensions();

  const title = state.heading === 'new' ? TEXT.headingNew : state.heading === 'edit' ? TEXT.headingEdit : TEXT.headingView;
  useEffect(() => {
    onTitle?.(title);
  }, [onTitle, title]);

  // A new note left without anything entered is not kept (it would sit on My Day as unsent work).
  useEffect(
    () => () => {
      const s = form.getState();
      if (s.heading === 'new' && s.record?.state === 'draft' && !s.record.submittedAt && s.draft && isBlank(s.draft)) void form.discard();
    },
    [form],
  );

  // MOB-SUM-06: opening a note CCWIS holds is a record view, logged offline and sent at the next sync.
  const viewed = useRef(false);
  useEffect(() => {
    if (viewed.current || state.status !== 'ready' || !state.record?.server || !state.kind || !state.caseId) return;
    viewed.current = true;
    void recordViewed(ctx, state.kind === 'cps' ? 'investigation.contact' : 'casework.contact', id, { kind: state.kind, id: state.caseId });
  }, [ctx, id, state.status, state.record?.server, state.kind, state.caseId]);

  const people = useMemo(() => (state.caseData ? personOptions(state.caseData, state.codes.roles) : []), [state.caseData, state.codes.roles]);

  if (state.status === 'loading') {
    return (
      <Screen>
        <LoadingState label="Opening the note…" />
      </Screen>
    );
  }
  if (state.status === 'missing' || !state.draft || !state.kind) {
    return (
      <Screen>
        <Banner tone="warning" title="This note is not on this device">
          It may have been removed with its case.
        </Banner>
      </Screen>
    );
  }

  const editingSavedNote = state.heading === 'edit';
  const details = state.editable ? <EditForm form={form} state={state} people={people} tz={ctx.timeZone} now={ctx.clock.now()} /> : null;
  const speechAction = [styles.speechAction, { flexBasis: 140 * fontScale }];
  const readAloud = (
    <ReadAloudButton
      reader={reader}
      state={readState}
      readKey={`note:${id}`}
      what="this note"
      prominent={!state.editable}
      block
      style={state.editable ? speechAction : undefined}
      text={() =>
        noteSpeechText(
          {
            draft: state.draft!,
            contactNumber: state.record?.contactNumber ?? null,
            author: state.server?.author.name ?? null,
            addenda: state.server?.addenda ?? [],
          },
          { codes: state.codes, name: (pid) => people.find((p) => p.personId === pid)?.name ?? TEXT.unknownPerson, timeZone: ctx.timeZone },
        )
      }
    />
  );
  const body = (
    <View style={styles.column}>
      <StatusBanner state={state} tz={ctx.timeZone} form={form} onOpenConflict={onOpenConflict} />
      {!editingSavedNote ? details : null}
      <FormSection title={state.editable ? 'Visit notes' : FIELD_LABELS.notes}>
        {state.editable ? (
          <Field
            label={FIELD_LABELS.notes}
            required={isRequired('notes', state.required)}
            hint='Start a line with "- " for a list.'
            value={state.inputs.notes}
            multiline
            style={[styles.notes, editingSavedNote && styles.editNotes]}
            onChangeText={(t) => form.setNotesText(t)}
            error={firstError(state, 'notes')}
          />
        ) : (
          <Text selectable={false}>{richNoteToText(state.draft.notes) || '—'}</Text>
        )}
        <View style={styles.noteActions}>
          {state.editable ? (
            <View style={styles.row}>
              <DictationButton
                dictation={dictation}
                state={dictationState}
                field="notes"
                label={FIELD_LABELS.notes}
                block
                style={speechAction}
                onHeard={(t) => form.appendToNotes(t)}
              />
              {readAloud}
            </View>
          ) : readAloud}
          {onOpen && state.caseId ? (
            <NoteLinks
              ctx={ctx}
              contactId={id}
              kind={state.kind}
              caseId={state.caseId}
              label={state.draft.occurredAt ? `Visit note, ${formatDate(Date.parse(state.draft.occurredAt), ctx.timeZone)}` : 'Visit note'}
              onOpen={onOpen}
            />
          ) : null}
        </View>
      </FormSection>
      {editingSavedNote ? details : null}
      {state.editable ? (
        <SubmitBar form={form} state={state} onDiscarded={onDiscarded} onOpen={onOpen} />
      ) : (
        <>
          <Review state={state} people={people} tz={ctx.timeZone} />
          <AfterSubmit form={form} state={state} dictation={dictation} dictationState={dictationState} />
        </>
      )}
    </View>
  );

  // Submitting (or starting a correction) swaps the form for the note: show its status at the top.
  const topKey = state.editable ? 'form' : 'note';
  const scrollKey = `visit:${id}`;
  if (layout.split && state.caseData) {
    return (
      <Screen scrollKey={scrollKey} topKey={topKey}>
        <View style={styles.split}>
          <View style={styles.side}>
            <CaseContext state={state} people={people} />
          </View>
          <View style={styles.main}>{body}</View>
        </View>
      </Screen>
    );
  }
  return <Screen scrollKey={scrollKey} topKey={topKey}>{body}</Screen>;
}

// ----- status ------------------------------------------------------------------------------------------

function StatusBanner({
  state,
  tz,
  form,
  onOpenConflict,
}: {
  state: VisitFormState;
  tz: string;
  form: VisitForm;
  onOpenConflict?: (conflictId: string) => void;
}) {
  const r = state.record!;
  const saved = state.lastSavedAt ? `${TEXT.savedOnDevice} at ${formatTime(Date.parse(state.lastSavedAt), tz)}.` : `${TEXT.savedOnDevice}.`;
  if (state.saveError)
    return (
      <Banner tone="error" title="The last change was not saved on this device">
        {`Try the change again. (${state.saveError})`}
      </Banner>
    );
  switch (r.state) {
    case 'draft':
      return (
        <View accessibilityLiveRegion="none">
          <Badge tone="info" icon="content-save-outline" label={saved} />
        </View>
      );
    case 'queued':
      return <Banner tone="info" title={TEXT.queued} />;
    case 'sending':
      return <Banner tone="info" title={TEXT.sending} />;
    case 'synced':
      return <Banner tone="success" title={`${TEXT.synced}${r.contactNumber ? ` · Contact ID ${r.contactNumber}` : ''}`} />;
    case 'attention':
      if (state.attention === 'access-lost') return <Banner tone="error" title={TEXT.attention}>{ATTENTION_MESSAGES['access-lost']}</Banner>;
      if (state.attention === 'needs-support') return <Banner tone="error" title={TEXT.attention}>{ATTENTION_MESSAGES['needs-support']}</Banner>;
      if (state.attention === 'conflict')
        return (
          <Banner
            tone="warning"
            title="Someone changed this note in CCWIS too"
            action={
              <Button
                kind="secondary"
                label="Choose a version"
                onPress={async () => {
                  const k = state.conflict ?? (await form.compareConflict());
                  if (k && k.state === 'open') onOpenConflict?.(k.id);
                }}
              />
            }
          >
            Choose which changes to keep. Changes made on one side only are kept as they are.
          </Banner>
        );
      return (
        <Banner tone="error" title={TEXT.attention}>
          {[...(state.errors.form ?? []), 'Fix the fields marked below, then submit again.'].join(' ')}
        </Banner>
      );
  }
}

// ----- the form ---------------------------------------------------------------------------------------

function firstError(state: VisitFormState, f: FormField): string | null {
  return state.inputErrors[f]?.[0] ?? state.errors[f]?.[0] ?? null;
}

function EditForm({
  form,
  state,
  people,
  tz,
  now,
}: {
  form: VisitForm;
  state: VisitFormState;
  people: readonly PersonOption[];
  tz: string;
  now: number;
}) {
  const colors = useColors();
  const styles = useStyles();
  const d = state.draft!;
  const kind = state.kind as CaseKind;
  const req = (f: string) => isRequired(f, state.required);
  const extras = extrasFor(kind);
  const purposes = state.caseData ? purposeOptions(state.codes, state.caseData) : [];
  const start = d.occurredAt ? Date.parse(d.occurredAt) : null;
  const end = d.endedAt ? Date.parse(d.endedAt) : null;
  const endError = firstError(state, 'end-time') ??
    (start !== null && end !== null && end < start ? MESSAGES.beforeStart : null);
  const latestStart = new Date(now + (kind === 'cps' ? CPS_FUTURE_SLACK_MS : 0));
  const duration = hoursMinutes(minutesBetween(d.occurredAt, d.endedAt));

  return (
    <>
      <FormSection title={TEXT.sectionContact}>
        <FieldGroup label={FIELD_LABELS.purposes} required={req('purposes')} error={firstError(state, 'purposes')}>
          {purposes.map((o) => (
            <CheckRow key={o.key} label={o.label} checked={d.purposes.includes(o.key)} onChange={(on) => form.togglePurpose(o.key, on)} />
          ))}
        </FieldGroup>
        <OptionPicker
          label={FIELD_LABELS.type}
          value={d.type}
          options={state.codes['contact-type']}
          onChange={(type) => form.update({ type })}
          required={req('type')}
          error={firstError(state, 'type')}
        />
        <OptionPicker
          label={FIELD_LABELS.location}
          value={d.locationCode}
          options={state.codes['contact-location']}
          onChange={(locationCode) => form.update({ locationCode })}
          required={req('location')}
          error={firstError(state, 'location')}
        />
        <Field
          label={FIELD_LABELS.place}
          value={d.location}
          maxLength={200}
          onChangeText={(location) => form.update({ location })}
          error={firstError(state, 'place')}
        />
      </FormSection>

      <FormSection title="Visit times">
        <View style={styles.row}>
          <Button kind="secondary" icon="play-circle-outline" label={TEXT.startNow} hint="Sets the start to now" onPress={() => form.startNow()} />
          <Button kind="secondary" icon="stop-circle-outline" label={TEXT.endNow} hint="Sets the end to now" onPress={() => form.endNow()} />
        </View>
        <DateTimeField
          label={`${FIELD_LABELS.date} and ${FIELD_LABELS.start.toLowerCase()}`}
          value={start}
          onChange={(ms) => form.setStart(ms)}
          timeZone={tz}
          required
          maximumDate={latestStart}
          error={firstError(state, 'date') ?? firstError(state, 'start')}
        />
        <DateTimeField
          label={FIELD_LABELS['end-time']}
          value={end}
          onChange={(ms) => form.setEnd(ms)}
          timeZone={tz}
          minimumDate={start === null ? undefined : new Date(start)}
          required={req('end-time')}
          clearable
          error={endError}
        />
        <KeyValue label={TEXT.duration} value={duration || '—'} />
        <FieldGroup label={FIELD_LABELS.travel} error={firstError(state, 'travel')}>
          <View style={[styles.row, styles.pad]}>
            <View style={styles.half}>
              <Field
                label={TEXT.hours}
                value={state.inputs.travelHours}
                keyboardType="number-pad"
                maxLength={2}
                onChangeText={(h) => form.setTravel(h, state.inputs.travelMinutes)}
              />
            </View>
            <View style={styles.half}>
              <Field
                label={TEXT.minutes}
                value={state.inputs.travelMinutes}
                keyboardType="number-pad"
                maxLength={2}
                onChangeText={(m) => form.setTravel(state.inputs.travelHours, m)}
              />
            </View>
          </View>
        </FieldGroup>
      </FormSection>

      <FormSection title="People involved">
        <FieldGroup testID="visit-participants" label={FIELD_LABELS.participants} required={req('participants')} error={firstError(state, 'participants')}>
          {people.map((p) => (
            <CheckRow
              key={p.personId}
              label={p.name}
              detail={p.roles ? `${TEXT.role}: ${p.roles}` : undefined}
              checked={d.participantPersonIds.includes(p.personId)}
              onChange={(on) => form.toggleParticipant(p.personId, on)}
            />
          ))}
        </FieldGroup>
        {d.otherPersons.map((o, i) => (
          <Card key={i}>
            <Field
              label={TEXT.otherName}
              required
              value={o.name}
              maxLength={OTHER_NAME_MAX}
              onChangeText={(name) => form.updateOther(i, { name })}
              error={state.tried && !o.name.trim() ? TEXT.otherNameRequired : null}
            />
            <Field label={TEXT.otherRole} value={o.role ?? ''} maxLength={OTHER_ROLE_MAX} onChangeText={(role) => form.updateOther(i, { role })} />
            <Button kind="danger-outline" icon="close" label={TEXT.removeOther} block accessibilityLabel={`Remove other person ${i + 1}`} onPress={() => form.removeOther(i)} />
          </Card>
        ))}
        {firstError(state, 'others') ? <Text color={colors.error}>{firstError(state, 'others')}</Text> : null}
        <Button
          kind="secondary"
          icon="account-plus-outline"
          label={TEXT.addOther}
          block
          accessibilityLabel="Add an other person"
          disabled={d.otherPersons.length >= MAX_OTHER_PERSONS}
          hint={d.otherPersons.length >= MAX_OTHER_PERSONS ? TEXT.othersLimit : 'Someone who took part but is not on the case'}
          onPress={() => form.addOther()}
        />
        <FieldGroup testID="visit-subjects" label={FIELD_LABELS.subjects} hint={TEXT.subjectsHint} required={req('subjects')} error={firstError(state, 'subjects')}>
          {people.map((p) => (
            <CheckRow
              key={p.personId}
              label={p.name}
              checked={d.subjectPersonIds.includes(p.personId)}
              onChange={(on) => form.toggleSubject(p.personId, on)}
            />
          ))}
        </FieldGroup>
      </FormSection>

      <FormSection title="Visit outcome">
        <FieldGroup label={FIELD_LABELS.direction} required={req('direction')} error={firstError(state, 'direction')}>
          {state.codes['contact-direction'].map((o) => (
            <RadioRow key={o.key} label={o.label} selected={d.direction === o.key} onSelect={() => form.update({ direction: o.key })} />
          ))}
        </FieldGroup>
        <FieldGroup label={FIELD_LABELS.outcome} required={req('outcome')} error={firstError(state, 'outcome')}>
          <RadioRow label={TEXT.attempted} selected={d.completed === false} onSelect={() => form.update({ completed: false })} />
          <RadioRow label={TEXT.completed} selected={d.completed === true} onSelect={() => form.update({ completed: true })} />
        </FieldGroup>
        {extras.childSeenAlone ? (
          <Toggle label={FIELD_LABELS.childSeenAlone} value={d.childSeenAlone === true} onChange={(v) => form.update({ childSeenAlone: v })} />
        ) : null}
        {extras.inResidence ? (
          <Toggle label={FIELD_LABELS.inResidence} value={d.inResidence === true} onChange={(v) => form.update({ inResidence: v })} />
        ) : null}
        <KeyValue label={TEXT.source} value={labelOf(state.codes['contact-source'], sourceOf(kind))} />
      </FormSection>
    </>
  );
}

function SubmitBar({
  form,
  state,
  onDiscarded,
  onOpen,
}: {
  form: VisitForm;
  state: VisitFormState;
  onDiscarded?: () => void;
  onOpen?: (href: string) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const isNew = state.heading === 'new';
  return (
    <Section>
      {state.problems.length ? (
        <Banner
          tone="error"
          title={TEXT.submitProblem}
          action={
            state.blockedBy?.kind === 'body-diagram' && onOpen ? (
              <Button kind="secondary" icon="human-handsup" label="Open the body diagram" onPress={() => onOpen(routes.bodyDiagram(state.id))} />
            ) : undefined
          }
        >
          {state.problems.join('\n')}
        </Banner>
      ) : null}
      <Button label={TEXT.submit} icon="send" block busy={state.busy} onPress={() => void form.submit()} hint="Makes the note read-only and sends it to CCWIS" />
      {isNew && !confirm ? <Button kind="danger-outline" icon="delete-outline" label={TEXT.discard} block onPress={() => setConfirm(true)} /> : null}
      {isNew && confirm ? (
        <ConfirmationCard
          title="Delete this draft?"
          description="It cannot be recovered."
          cancelLabel="Keep"
          confirmLabel="Delete"
          onCancel={() => setConfirm(false)}
          onConfirm={async () => {
            await form.discard();
            onDiscarded?.();
          }}
        />
      ) : null}
    </Section>
  );
}

// ----- review, correction and addendum (MOB-VIS-07) ------------------------------------------------------

function Review({ state, people, tz }: { state: VisitFormState; people: readonly PersonOption[]; tz: string }) {
  const d = state.draft!;
  const name = (pid: string) => people.find((p) => p.personId === pid)?.name ?? TEXT.unknownPerson;
  const time = (iso: string | null) => (iso ? formatDateTime(Date.parse(iso), tz) : null);
  const codes = state.codes;
  const kind = state.kind as CaseKind;
  return (
    <Section>
      <FormSection title={TEXT.sectionContact} compact>
        {state.record?.contactNumber ? <KeyValue label="Contact ID" value={state.record.contactNumber} /> : null}
        <KeyValue label={FIELD_LABELS.purposes} value={d.purposes.map((p) => labelOf(codes['contact-purpose'], p)).join(', ') || null} />
        <KeyValue label={FIELD_LABELS.type} value={labelOf(codes['contact-type'], d.type) || null} />
        <KeyValue label={FIELD_LABELS.location} value={labelOf(codes['contact-location'], d.locationCode) || null} />
        <KeyValue label={FIELD_LABELS.place} value={d.location || null} />
        <KeyValue label={FIELD_LABELS.direction} value={labelOf(codes['contact-direction'], d.direction) || null} />
        <KeyValue label={TEXT.source} value={labelOf(codes['contact-source'], sourceOf(kind))} />
        {state.server ? <KeyValue label="Entered by" value={[state.server.author.name, state.server.author.unit].filter(Boolean).join(' - ')} /> : null}
        {state.server ? <KeyValue label="Date of entry" value={time(state.server.createdAt)} /> : null}
      </FormSection>
      <FormSection title="Visit times" compact>
        <KeyValue label="Start" value={time(d.occurredAt)} />
        <KeyValue label="End" value={time(d.endedAt)} />
        <KeyValue label={TEXT.duration} value={hoursMinutes(minutesBetween(d.occurredAt, d.endedAt)) || null} />
        <KeyValue label={FIELD_LABELS.travel} value={hoursMinutes(d.travelMinutes) || null} />
      </FormSection>
      <FormSection title="People involved" compact>
        <KeyValue
          label={FIELD_LABELS.participants}
          value={[...d.participantPersonIds.map(name), ...d.otherPersons.map((o) => (o.role ? `${o.name} (${o.role})` : o.name))].join(', ') || null}
        />
        <KeyValue label={FIELD_LABELS.subjects} value={d.subjectPersonIds.map(name).join(', ') || null} />
      </FormSection>
      <FormSection title="Visit outcome" compact>
        <KeyValue label={FIELD_LABELS.outcome} value={d.completed === null ? null : d.completed ? TEXT.completed : TEXT.attempted} />
        <KeyValue label={FIELD_LABELS.childSeenAlone} value={d.childSeenAlone ? 'Yes' : 'No'} />
        {kind === 'service' ? <KeyValue label={FIELD_LABELS.inResidence} value={d.inResidence ? 'Yes' : 'No'} /> : null}
      </FormSection>
      {state.server?.addenda.map((a) => (
        <Card key={a.id}>
          <Text variant="label">{`${TEXT.addendumLabel} · ${time(a.createdAt)}${a.authorName ? ` · ${a.authorName}` : ''}`}</Text>
          <Text>{a.narrative}</Text>
        </Card>
      ))}
    </Section>
  );
}

function AfterSubmit({
  form,
  state,
  dictation,
  dictationState,
}: {
  form: VisitForm;
  state: VisitFormState;
  dictation: Dictation;
  dictationState: DictationState;
}) {
  const colors = useColors();
  const styles = useStyles();
  const [text, setText] = useState('');
  const [done, setDone] = useState(false);
  return (
    <Section>
      {state.pendingAddenda.map((a) => (
        <Card key={a.commandId} accent={a.state === 'attention' ? colors.error : colors.info}>
          <Text variant="label">{a.state === 'attention' ? `${TEXT.addendumLabel} · ${TEXT.attention}` : `${TEXT.addendumLabel} · ${TEXT.queued}`}</Text>
          <Text>{a.narrative}</Text>
          {a.error ? <Text color={colors.error}>{a.error}</Text> : null}
        </Card>
      ))}
      {state.correction === 'correction' ? (
        <>
          {state.editableUntil ? <Text muted>{TEXT.correctUntil(state.editableUntil)}</Text> : null}
          <Button kind="secondary" icon="pencil-outline" label={TEXT.correct} block onPress={() => void form.beginCorrection()} />
        </>
      ) : null}
      {state.correction === 'addendum' ? (
        <FormSection title={TEXT.addendum}>
          <Text muted>{TEXT.addendumHint}</Text>
          <Field
            label={TEXT.addendumLabel}
            value={text}
            multiline
            style={styles.notes}
            maxLength={20000}
            onChangeText={(t) => {
              setText(t);
              setDone(false);
            }}
          />
          <DictationButton
            dictation={dictation}
            state={dictationState}
            field="addendum"
            label={TEXT.addendumLabel}
            block
            onHeard={(t) => setText((cur) => (cur && !/\s$/.test(cur) ? `${cur} ${t}` : `${cur}${t}`))}
          />
          {state.problems.length ? <Banner tone="error" title={TEXT.submitProblem}>{state.problems.join('\n')}</Banner> : null}
          {done ? <Banner tone="success" title={TEXT.queued} /> : null}
          <Button
            label={TEXT.submitAddendum}
            icon="send"
            block
            busy={state.busy}
            disabled={!text.trim()}
            onPress={async () => {
              const r = await form.addAddendum(text);
              if (r.ok) {
                setText('');
                setDone(true);
              }
            }}
          />
        </FormSection>
      ) : null}
    </Section>
  );
}

// ----- the case beside the form on tablets -----------------------------------------------------------------

function CaseContext({ state, people }: { state: VisitFormState; people: readonly PersonOption[] }) {
  const styles = useStyles();
  const c = state.caseData!;
  return (
    <Section title={c.caseLabel}>
      <Text muted>{c.caseNumber}</Text>
      {c.warnings.map((w, i) => (
        <Banner key={i} tone="warning" title={w.label}>
          {w.detail ?? undefined}
        </Banner>
      ))}
      <Card>
        {people.map((p) => (
          <View key={p.personId} style={styles.person}>
            <Text variant="label">{p.name}</Text>
            {p.roles ? (
              <Text variant="small" muted>
                {p.roles}
              </Text>
            ) : null}
          </View>
        ))}
      </Card>
    </Section>
  );
}

const useStyles = makeStyles((colors) => ({
  column: { gap: space.lg },
  split: { flexDirection: 'row', gap: space.xl, alignItems: 'flex-start' },
  side: { width: 300, gap: space.md },
  main: { flex: 1 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: space.sm },
  speechAction: { flexGrow: 1, flexShrink: 1 },
  noteActions: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider, paddingTop: space.md, gap: space.sm },
  pad: { padding: space.sm },
  half: { flexGrow: 1, flexBasis: 120 },
  notes: { minHeight: 160 },
  editNotes: { minHeight: 192 },
  person: { paddingVertical: space.xs },
}));
