import type { BriefcaseCase, CaseKind, ContactNote } from '@/core/api/types';
import * as brief from '@/core/db/repos/briefcase';
import * as conflictRepo from '@/core/db/repos/conflicts';
import * as contacts from '@/core/db/repos/contacts';
import * as outbox from '@/core/db/repos/outbox';
import {
  draftFromNote,
  MESSAGES,
  richNoteToText,
  textToRichNote,
  type ContactDraft,
} from '@/core/domain/contact-note-rules';
import type { ErrorDetail } from '@/core/shared';
import { formatDateTime, toZonedIso } from '@/core/util/time';
import * as visits from '@/services/contacts';
import type { ServiceContext } from '@/services/context';
import {
  FORM_CODE_KEYS,
  addOther as addOtherPerson,
  forSubmit,
  missingFields,
  newVisitPreset,
  parseDate,
  parseTime,
  removeOther as removeOtherPerson,
  roleTableKey,
  timeText,
  dateText,
  toggle,
  travelMinutesOf,
  travelParts,
  updateOther as updateOtherPerson,
  wallDateOf,
  zonedIso,
  type FormCodes,
} from './form-model';
import { appendDictated } from './speech/append';
import { formFieldOf, missingFieldsMessage, TEXT, type FormField } from './labels';

/**
 * The visit note screen's controller (MOB-VIS-01..07), plain TypeScript so it runs in Node tests.
 * Every change is written to the encrypted store at once (MOB-VIS-03), in order and without losing
 * the latest keystroke; Start and End stamp corrected time (MOB-VIS-04); people come from the case
 * (MOB-VIS-06); submit makes the note read-only and queues it, and a synced note is corrected inside
 * the edit window or given an addendum after it (MOB-VIS-07). Screens subscribe to `getState()`.
 */

export type FieldErrors = Partial<Record<FormField | 'form', string[]>>;

/** Why a note in Needs attention cannot simply be fixed and sent again (Spec, tech §12.1). */
export type AttentionKind = 'fix' | 'conflict' | 'access-lost' | 'needs-support' | null;

export const ATTENTION_MESSAGES = {
  'access-lost': 'You can no longer work on this case. Your supervisor has your note.',
  'needs-support': 'This item needs support. Your work is safe on this device.',
} as const;

export interface VisitFormState {
  readonly status: 'loading' | 'ready' | 'missing';
  readonly id: string;
  readonly kind: CaseKind | null;
  readonly caseId: string | null;
  readonly caseData: BriefcaseCase | null;
  readonly codes: FormCodes;
  /** The agency's required fields (contactSettings.required). */
  readonly required: readonly string[];
  readonly record: contacts.ContactRecord | null;
  /** The note as the form shows it: the draft being edited, or the submitted or CCWIS copy. */
  readonly draft: ContactDraft | null;
  /** CCWIS's copy, for review: contact ID, author, addenda. */
  readonly server: ContactNote | null;
  readonly editable: boolean;
  readonly heading: 'new' | 'edit' | 'view';
  /** What the text boxes hold, including input that does not parse yet. */
  readonly inputs: {
    readonly date: string;
    readonly start: string;
    readonly end: string;
    readonly travelHours: string;
    readonly travelMinutes: string;
    readonly notes: string;
  };
  /** Input that cannot be turned into a value yet (bad date, time or travel). */
  readonly inputErrors: FieldErrors;
  /** Errors from the last submit, the device's checks and CCWIS's answer, by field. */
  readonly errors: FieldErrors;
  /** Shown at the top after a submit attempt. */
  readonly problems: readonly string[];
  /** Another feature's work tied to the note stopped the submit (body diagram unfinished, MOB-BODY-08). */
  readonly blockedBy: { readonly kind: 'body-diagram'; readonly ids: readonly string[] } | null;
  readonly tried: boolean;
  readonly attention: AttentionKind;
  /** Addenda submitted on the device and not in CCWIS yet (MOB-VIS-07), with their send state. */
  readonly pendingAddenda: readonly { readonly commandId: string; readonly narrative: string; readonly state: 'queued' | 'sending' | 'attention'; readonly error: string | null }[];
  /** MOB-SYNC-05: the fields changed both on the device and in CCWIS, once compared. */
  readonly conflict: conflictRepo.ConflictRecord | null;
  readonly correction: 'correction' | 'addendum' | 'none';
  /** End of the edit window, as text in the agency's zone. */
  readonly editableUntil: string | null;
  readonly lastSavedAt: string | null;
  readonly saveError: string | null;
  readonly busy: boolean;
}

const EMPTY_CODES: FormCodes = {
  'contact-type': [],
  'contact-purpose': [],
  'contact-location': [],
  'contact-direction': [],
  'contact-source': [],
  roles: [],
};

const EMPTY_INPUTS = { date: '', start: '', end: '', travelHours: '', travelMinutes: '', notes: '' };

function inputsOf(d: ContactDraft | null, tz: string): VisitFormState['inputs'] {
  if (!d) return EMPTY_INPUTS;
  const travel = travelParts(d.travelMinutes);
  return {
    date: dateText(d.occurredAt, tz),
    start: timeText(d.occurredAt, tz),
    end: timeText(d.endedAt, tz),
    travelHours: travel.hours,
    travelMinutes: travel.minutes,
    notes: richNoteToText(d.notes),
  };
}

function byField(errors: readonly ErrorDetail[]): FieldErrors {
  const out: FieldErrors = {};
  for (const e of errors) {
    const f = formFieldOf(e.field);
    (out[f] ??= []).push(e.message);
  }
  return out;
}

export class VisitForm {
  private state: VisitFormState;
  private readonly listeners = new Set<() => void>();
  private dirty = false;
  private writing: Promise<void> | null = null;
  private unsubscribeDb: (() => void) | null = null;
  private disposed = false;

  constructor(
    private readonly ctx: ServiceContext,
    id: string,
  ) {
    this.state = {
      status: 'loading',
      id,
      kind: null,
      caseId: null,
      caseData: null,
      codes: EMPTY_CODES,
      required: [],
      record: null,
      draft: null,
      server: null,
      editable: false,
      heading: 'view',
      inputs: EMPTY_INPUTS,
      inputErrors: {},
      errors: {},
      problems: [],
      blockedBy: null,
      tried: false,
      attention: null,
      pendingAddenda: [],
      conflict: null,
      correction: 'none',
      editableUntil: null,
      lastSavedAt: null,
      saveError: null,
      busy: false,
    };
  }

  /** MOB-VIS-01: starts a new note on a case and opens it. */
  static async create(ctx: ServiceContext, kind: CaseKind, caseId: string): Promise<string> {
    const c = await brief.getCase(ctx.db, kind, caseId);
    if (!c) throw new Error('CASE_NOT_ON_DEVICE');
    return visits.newVisit(ctx, kind, caseId, newVisitPreset(kind, c.data));
  }

  getState = (): VisitFormState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Loads the note, its case and code tables, and follows changes the sync engine makes. */
  async open(): Promise<void> {
    await this.reload(true);
    if (this.disposed || this.unsubscribeDb) return;
    this.unsubscribeDb = this.ctx.db.onChange((tables) => {
      if (tables.has('contact') || tables.has('outbox') || tables.has('case_record') || tables.has('conflict')) void this.reload(false);
    });
  }

  /** Reads the note again from the store (after a sync, or when the screen comes back into view). */
  async refresh(): Promise<void> {
    await this.reload(true);
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribeDb?.();
    this.unsubscribeDb = null;
    this.listeners.clear();
  }

  /** Resolves once every change so far is in the encrypted store. */
  async flushed(): Promise<void> {
    while (this.writing) await this.writing;
  }

  // ----- editing (each writes at once, MOB-VIS-03) -------------------------------------------------

  update(patch: Partial<ContactDraft>): void {
    if (!this.state.editable || !this.state.draft) return;
    this.setDraft({ ...this.state.draft, ...patch });
  }

  togglePurpose(key: string, on: boolean): void {
    if (this.state.draft) this.update({ purposes: toggle(this.state.draft.purposes, key, on) });
  }

  /** MOB-VIS-06: only the case's people can be picked. */
  toggleParticipant(personId: string, on: boolean): void {
    if (!this.isMember(personId) || !this.state.draft) return;
    this.update({ participantPersonIds: toggle(this.state.draft.participantPersonIds, personId, on) });
  }

  toggleSubject(personId: string, on: boolean): void {
    if (!this.isMember(personId) || !this.state.draft) return;
    this.update({ subjectPersonIds: toggle(this.state.draft.subjectPersonIds, personId, on) });
  }

  addOther(): void {
    if (this.state.editable && this.state.draft) this.setDraft(addOtherPerson(this.state.draft));
  }

  updateOther(i: number, patch: { name?: string; role?: string }): void {
    if (this.state.editable && this.state.draft) this.setDraft(updateOtherPerson(this.state.draft, i, patch));
  }

  removeOther(i: number): void {
    if (this.state.editable && this.state.draft) this.setDraft(removeOtherPerson(this.state.draft, i));
  }

  /** MOB-VIS-04: Start stamps corrected (server) time in the agency's zone. */
  startNow(): void {
    this.setVisitTime('start', visits.stamp(this.ctx));
  }

  /** MOB-VIS-04: End stamps corrected time. */
  endNow(): void {
    this.setVisitTime('end-time', visits.stamp(this.ctx));
  }

  /** The worker picks the start (date and time) in the agency's zone, in whole minutes. */
  setStart(ms: number | null): void {
    const at = ms === null ? null : toZonedIso(Math.floor(ms / 60_000) * 60_000, this.tz);
    this.setVisitTime('start', at);
  }

  /** The worker picks the end; clearing it removes the end time. */
  setEnd(ms: number | null): void {
    const at = ms === null ? null : toZonedIso(Math.floor(ms / 60_000) * 60_000, this.tz);
    this.setVisitTime('end-time', at);
  }

  /** The worker corrects the contact date; the start and end keep their times of day. */
  setDate(text: string): void {
    this.setTimes({ date: text });
  }

  setStartTime(text: string): void {
    this.setTimes({ start: text });
  }

  setEndTime(text: string): void {
    this.setTimes({ end: text });
  }

  setTravel(hours: string, minutes: string): void {
    if (!this.state.editable || !this.state.draft) return;
    const t = travelMinutesOf(hours, minutes);
    const inputs = { travelHours: hours, travelMinutes: minutes };
    if (!t.ok) {
      this.patch({ inputs: { ...this.state.inputs, ...inputs }, inputErrors: { ...this.state.inputErrors, travel: [TEXT.badTravel] } });
      return;
    }
    this.setDraft({ ...this.state.draft, travelMinutes: t.value }, inputs, ['travel']);
  }

  /** The notes as the worker types them; stored as CCWIS's rich note (paragraphs and lists). */
  setNotesText(text: string): void {
    if (!this.state.editable || !this.state.draft) return;
    this.setDraft({ ...this.state.draft, notes: textToRichNote(text) }, { notes: text });
  }

  /** MOB-VIS-05: a phrase heard by talk-to-text is added where the notes end. */
  appendToNotes(text: string): void {
    const heard = text.trim();
    if (!heard) return;
    this.setNotesText(appendDictated(this.state.inputs.notes, heard));
  }

  // ----- submit, correction, addendum (MOB-VIS-07) ------------------------------------------------

  /** Submit makes the note read-only and queues it; errors stay beside their fields. */
  async submit(): Promise<visits.SubmitResult | { ok: false; errors: ErrorDetail[] }> {
    const s = this.state;
    if (!s.editable || !s.draft || s.busy) return { ok: false, errors: [] };
    const inputProblems = Object.values(s.inputErrors).flat();
    if (inputProblems.length) {
      this.patch({ tried: true, problems: inputProblems });
      return { ok: false, errors: [] };
    }
    this.patch({ busy: true, tried: true });
    try {
      const cleaned = forSubmit(s.draft);
      if (JSON.stringify(cleaned) !== JSON.stringify(s.draft)) this.setDraft(cleaned);
      await this.flushed();
      let r: visits.SubmitResult;
      try {
        r = await visits.submitVisit(this.ctx, s.id);
      } catch (e) {
        // A feature hook refused the submit inside its transaction: nothing was queued.
        const err = e as { name?: string; message?: string; diagrams?: readonly { diagramId: string }[] };
        this.patch({
          problems: [err.message ?? String(e)],
          blockedBy: err.name === 'BodyDiagramIncompleteError' ? { kind: 'body-diagram', ids: (err.diagrams ?? []).map((d) => d.diagramId) } : null,
        });
        return { ok: false, errors: [] };
      }
      this.patch({ blockedBy: null });
      if (!r.ok) {
        const missing = missingFields(cleaned, this.state.required);
        const others = r.errors.filter((e) => e.code !== 'REQUIRED').map((e) => e.message);
        this.patch({
          errors: byField(r.errors),
          problems: [...(missing.length ? [missingFieldsMessage(missing)] : []), ...others],
        });
      } else {
        this.patch({ errors: {}, problems: [] });
      }
      await this.reload(true);
      return r;
    } finally {
      this.patch({ busy: false });
    }
  }

  /** Opens a synced note for correction inside the 24-hour edit window. */
  async beginCorrection(): Promise<void> {
    await visits.beginCorrection(this.ctx, this.state.id);
    this.patch({ tried: false, errors: {}, problems: [] });
    await this.reload(true);
  }

  /** After the edit window, a correction is an addendum (contact.revise). */
  async addAddendum(text: string): Promise<visits.SubmitResult> {
    this.patch({ busy: true });
    try {
      const r = await visits.addAddendum(this.ctx, this.state.id, text);
      if (!r.ok) this.patch({ problems: r.errors.map((e) => e.message) });
      else this.patch({ problems: [] });
      await this.reload(false);
      return r;
    } finally {
      this.patch({ busy: false });
    }
  }

  /**
   * MOB-SYNC-05: after CCWIS answered that the note changed there too, compare field by field.
   * Changes on one side only merge by themselves; the fields changed on both sides are returned for
   * the worker to choose.
   */
  async compareConflict(): Promise<conflictRepo.ConflictRecord | null> {
    const k = await visits.prepareConflict(this.ctx, this.state.id);
    this.patch({ conflict: k && k.state === 'open' ? k : null });
    await this.reload(true);
    return k;
  }

  /** The worker's choice per field; the merged note is sent as a new correction. */
  async resolveConflict(choices: Record<string, 'device' | 'server'>): Promise<void> {
    const k = this.state.conflict;
    if (!k) return;
    await visits.resolveConflict(this.ctx, k.id, choices);
    this.patch({ conflict: null });
    await this.reload(true);
  }

  /** Deletes a new draft that was never submitted. */
  async discard(): Promise<void> {
    await this.flushed();
    await visits.discardDraft(this.ctx, this.state.id);
  }

  // ----- internals ---------------------------------------------------------------------------------

  private get tz(): string {
    return this.ctx.timeZone;
  }

  private isMember(personId: string): boolean {
    return !!this.state.caseData?.people.some((p) => p.personId === personId);
  }

  private setVisitTime(field: 'start' | 'end-time', at: string | null): void {
    const { editable, draft, inputErrors } = this.state;
    if (!editable || !draft) return;

    const isStart = field === 'start';
    const occurredAt = isStart ? at : draft.occurredAt;
    const endedAt = isStart ? draft.endedAt : at;
    if (occurredAt && endedAt && Date.parse(endedAt) < Date.parse(occurredAt)) {
      this.patch({ inputErrors: { ...inputErrors, [field]: [MESSAGES.beforeStart] } });
      return;
    }

    const otherField = isStart ? 'end-time' : 'start';
    const clear: FormField[] = isStart ? ['date', 'start'] : ['end-time'];
    if (inputErrors[otherField]?.[0] === MESSAGES.beforeStart) clear.push(otherField);
    const inputs = isStart ? { date: dateText(at, this.tz), start: timeText(at, this.tz) } : { end: timeText(at, this.tz) };
    this.setDraft({ ...draft, occurredAt, endedAt }, inputs, clear);
  }

  private setTimes(change: Partial<Pick<VisitFormState['inputs'], 'date' | 'start' | 'end'>>): void {
    const s = this.state;
    if (!s.editable || !s.draft) return;
    const inputs = { ...s.inputs, ...change };
    const inputErrors: FieldErrors = { ...s.inputErrors };
    delete inputErrors.date;
    delete inputErrors.start;
    delete inputErrors['end-time'];
    const date = inputs.date.trim() ? parseDate(inputs.date) : null;
    const start = inputs.start.trim() ? parseTime(inputs.start) : null;
    const end = inputs.end.trim() ? parseTime(inputs.end) : null;
    if (inputs.date.trim() && !date) inputErrors.date = [TEXT.badDate];
    if (inputs.start.trim() && !start) inputErrors.start = [TEXT.badTime];
    if (inputs.end.trim() && !end) inputErrors['end-time'] = [TEXT.badTime];
    let { occurredAt, endedAt } = s.draft;
    if (!inputs.date.trim() || !inputs.start.trim()) occurredAt = null;
    else if (date && start) occurredAt = zonedIso(date, start, this.tz);
    if (!inputs.end.trim()) endedAt = null;
    else if (end) {
      const day = date ?? (occurredAt ? wallDateOf(occurredAt, this.tz) : null);
      if (day) endedAt = zonedIso(day, end, this.tz);
    }
    this.state = { ...s, inputErrors };
    this.setDraft({ ...s.draft, occurredAt, endedAt }, inputs);
  }

  private setDraft(draft: ContactDraft, inputs: Partial<VisitFormState['inputs']> = {}, clear: FormField[] = []): void {
    const inputErrors = { ...this.state.inputErrors };
    for (const f of clear) delete inputErrors[f];
    this.patch({ draft, inputs: { ...this.state.inputs, ...inputs }, inputErrors, saveError: null });
    this.persist();
  }

  private persist(): void {
    this.dirty = true;
    if (!this.writing) this.writing = this.writeLoop();
  }

  /** One write at a time; the latest draft always wins, nothing typed is dropped. */
  private async writeLoop(): Promise<void> {
    try {
      while (this.dirty) {
        this.dirty = false;
        const draft = this.state.draft;
        if (!draft) break;
        try {
          await visits.saveDraft(this.ctx, this.state.id, draft);
          this.patch({ lastSavedAt: new Date(this.ctx.clock.now()).toISOString(), saveError: null });
        } catch (e) {
          this.patch({ saveError: e instanceof Error ? e.message : String(e) });
        }
      }
    } finally {
      this.writing = null;
    }
  }

  private async reload(full: boolean): Promise<void> {
    const ctx = this.ctx;
    const record = await contacts.getContact(ctx.db, this.state.id);
    if (this.disposed) return;
    if (!record) {
      this.patch({ status: 'missing', record: null, draft: null, editable: false });
      return;
    }
    const c = full || !this.state.caseData ? await brief.getCase(ctx.db, record.caseKind, record.caseId) : null;
    const caseData = c?.data ?? this.state.caseData;
    let codes = this.state.codes;
    if (full || codes === EMPTY_CODES) {
      const table = async (key: string) => (await brief.getRefData(ctx.db, key))?.values ?? [];
      const loaded = await Promise.all(FORM_CODE_KEYS.map(table));
      codes = {
        'contact-type': loaded[0]!,
        'contact-purpose': loaded[1]!,
        'contact-location': loaded[2]!,
        'contact-direction': loaded[3]!,
        'contact-source': loaded[4]!,
        roles: await table(roleTableKey(record.caseKind)),
      };
    }
    const now = ctx.clock.now();
    const attention = await this.attentionOf(record);
    const pendingAddenda = (await outbox.listForRecord(ctx.db, record.id))
      .filter((i) => i.type === 'contact.revise' && (i.state === 'queued' || i.state === 'sending' || i.state === 'attention'))
      .map((i) => ({
        commandId: i.commandId,
        narrative: (i.payload as { narrative?: string }).narrative ?? '',
        state: i.state as 'queued' | 'sending' | 'attention',
        error: i.state === 'attention' ? (i.lastError?.message ?? null) : null,
      }));
    const conflict =
      attention === 'conflict'
        ? ((await conflictRepo.listOpenConflicts(ctx.db)).find((k) => k.recordId === record.id) ?? null)
        : null;
    const canFix = attention === 'fix';
    const editable = (record.state === 'draft' || (record.state === 'attention' && canFix)) && visits.isEditable(record, now);
    // While editing, the screen's own draft is the newest; anything else comes from the store.
    const keepLocal = editable && this.state.editable && this.state.draft !== null && !full;
    const draft = keepLocal
      ? this.state.draft
      : (record.draft ?? (record.server ? draftFromNote(record.server) : null));
    const correction = visits.correctionKind(record, now);
    const savedAt = record.server?.createdAt ?? record.syncedAt;
    const heading: VisitFormState['heading'] = !editable ? 'view' : record.version === null ? 'new' : 'edit';
    const serverErrors = record.state === 'attention' && record.errors ? record.errors : null;
    const stateChanged = this.state.record !== null && this.state.record.state !== record.state;
    // CCWIS's answer replaces the device's own messages once the note's state moves.
    const errorPatch: Partial<VisitFormState> = serverErrors
      ? stateChanged || !this.state.tried
        ? { errors: byField(serverErrors), problems: [], tried: false }
        : {}
      : stateChanged && record.state !== 'draft'
        ? { errors: {}, problems: [], tried: false }
        : {};
    this.patch({
      status: 'ready',
      kind: record.caseKind,
      caseId: record.caseId,
      caseData,
      codes,
      required: caseData?.contactSettings.required ?? [],
      record,
      draft,
      server: record.server,
      editable,
      heading,
      inputs: keepLocal ? this.state.inputs : inputsOf(draft, this.tz),
      inputErrors: keepLocal ? this.state.inputErrors : {},
      ...errorPatch,
      attention,
      pendingAddenda,
      conflict,
      correction,
      editableUntil: correction === 'correction' && savedAt ? formatDateTime(Date.parse(savedAt) + visits.EDIT_WINDOW_HOURS * 3_600_000, this.tz) : null,
      lastSavedAt: this.state.lastSavedAt ?? record.updatedAt,
    });
  }

  private async attentionOf(record: contacts.ContactRecord): Promise<AttentionKind> {
    if (record.state !== 'attention') return null;
    const items = await outbox.listForRecord(this.ctx.db, record.id);
    const last = [...items].reverse().find((i) => i.state === 'attention');
    switch (last?.reason) {
      case 'access-lost':
        return 'access-lost';
      case 'idempotency-mismatch':
        return 'needs-support';
      case 'conflict':
        return 'conflict';
      default:
        return 'fix';
    }
  }

  private patch(p: Partial<VisitFormState>): void {
    this.state = { ...this.state, ...p };
    // After the screen closed, changes still reach the store (words dictated as it closed), unseen.
    if (this.disposed) return;
    for (const l of this.listeners) l();
  }
}
