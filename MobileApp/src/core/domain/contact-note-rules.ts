import type { ErrorDetail } from '../shared';
import {
  bodySchema,
  richNoteText,
  type CaseKind,
  type ContactBody,
  type RichNote,
} from './contact-note-schema';

/**
 * Contact-note rules on the device (MOB-VIS-01, -02, -04, -06). They mirror the CCWIS server so a
 * worker gets the server's own messages offline; the server still decides at sync (Spec, tech §3.1).
 * Sources, all in SourceCode/apps/api/src:
 * - required fields and messages: common/contact-note.ts (CONTACT_NOTE_FIELDS, MESSAGES, assertContactRequired)
 * - service case times and members: modules/casework/internal/contact.service.ts (validate)
 * - CPS case times, report date and people: modules/investigation/internal/investigation-contacts.ts (validate)
 * - code values: modules/config/config.api.ts (assertCodes)
 */

/** Fields `contacts.required-fields` can require (common/contact-note.ts CONTACT_NOTE_FIELDS). */
export const CONTACT_NOTE_FIELDS = [
  'purposes',
  'type',
  'location',
  'end-time',
  'participants',
  'direction',
  'outcome',
  'subjects',
  'notes',
] as const;
export type RequirableField = (typeof CONTACT_NOTE_FIELDS)[number];

/** CCWIS's messages, copied from common/contact-note.ts MESSAGES. */
export const REQUIRED_MESSAGES: Readonly<Record<RequirableField, readonly [field: string, message: string]>> = {
  purposes: ['purposes', 'Choose the contact purpose.'],
  type: ['type', 'Choose the contact type.'],
  location: ['locationCode', 'Choose the contact location.'],
  'end-time': ['endedAt', 'Enter the end time.'],
  participants: ['participantPersonIds', 'Choose the involved persons.'],
  direction: ['direction', 'Say whether the contact was initiated or received.'],
  outcome: ['completed', 'Say whether the contact was attempted or completed.'],
  subjects: ['subjectPersonIds', 'Choose who the contact is about.'],
  notes: ['notes', 'Write the notes.'],
};

export const MESSAGES = {
  requiredSummary: 'Fill in the required fields of the note.',
  serviceFuture: 'A contact cannot be recorded before it happens.',
  cpsFuture: 'The contact cannot be in the future.',
  beforeStart: 'The end time cannot be before the start time.',
  beforeReport: 'The contact cannot be before the report was received.',
  notMember: 'Choose people who are members of this case.',
  notOnCase: 'Choose people who are on the case.',
  tooLong: 'The note is too long (20,000 characters at most).',
  unknownCode: (v: string) => `Choose a current value; "${v}" is not one.`,
} as const;

/** CPS contacts may be up to five minutes ahead of server time (investigation-contacts.ts). */
export const CPS_FUTURE_SLACK_MS = 5 * 60_000;

/** The visit as the worker edits it on the device; stored as the draft's payload JSON. */
export interface ContactDraft {
  type: string | null;
  purposes: string[];
  occurredAt: string | null;
  endedAt: string | null;
  location: string;
  locationCode: string | null;
  direction: string | null;
  /** true = completed, false = attempted, null = not answered. */
  completed: boolean | null;
  participantPersonIds: string[];
  subjectPersonIds: string[];
  otherPersons: { name: string; role?: string }[];
  childSeenAlone: boolean | null;
  /** Service cases only. */
  inResidence: boolean | null;
  travelMinutes: number | null;
  /** Rich note: paragraphs and lists; the plain narrative is derived from it. */
  notes: RichNote | null;
}

export function emptyDraft(): ContactDraft {
  return {
    type: null,
    purposes: [],
    occurredAt: null,
    endedAt: null,
    location: '',
    locationCode: null,
    direction: null,
    completed: null,
    participantPersonIds: [],
    subjectPersonIds: [],
    otherPersons: [],
    childSeenAlone: null,
    inResidence: null,
    travelMinutes: null,
    notes: null,
  };
}

/** Turns the worker's text into the rich note blocks CCWIS stores: paragraphs, and "- " lines as a list. */
export function textToRichNote(text: string): RichNote | null {
  const blocks: RichNote['blocks'] = [];
  const bullet = /^\s*[-•*]\s+/;
  const numbered = /^\s*\d+[.)]\s+/;
  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    if (raw.trim().length === 0) continue;
    const kind = bullet.test(raw) ? 'ul' : numbered.test(raw) ? 'ol' : 'p';
    const content = [{ text: kind === 'ul' ? raw.replace(bullet, '') : kind === 'ol' ? raw.replace(numbered, '') : raw }];
    const last = blocks[blocks.length - 1];
    // Consecutive "- " lines make one list; consecutive "1." lines one numbered list.
    if (kind !== 'p' && last && last.type === kind) last.lines.push(content);
    else blocks.push({ type: kind, lines: [content] });
  }
  return blocks.length ? { blocks } : null;
}

/** The worker's editable text for a rich note (the inverse of textToRichNote, as plain text). */
export function richNoteToText(note: RichNote | null): string {
  return note ? richNoteText(note) : '';
}

export function draftNarrative(draft: Pick<ContactDraft, 'notes'>): string {
  return draft.notes ? richNoteText(draft.notes) : '';
}

/** The request body CCWIS expects for this case kind (Project Documentation §9.1). */
export function toRequestBody(kind: CaseKind, d: ContactDraft): Record<string, unknown> {
  const body: Record<string, unknown> = {
    type: d.type ?? '',
    occurredAt: d.occurredAt ?? '',
    participantPersonIds: d.participantPersonIds,
    narrative: draftNarrative(d),
  };
  if (d.purposes.length) body.purposes = d.purposes;
  if (d.endedAt) body.endedAt = d.endedAt;
  if (d.location.trim()) body.location = d.location.trim();
  if (d.locationCode) body.locationCode = d.locationCode;
  if (d.direction) body.direction = d.direction;
  if (d.completed !== null) body.completed = d.completed;
  if (d.subjectPersonIds.length) body.subjectPersonIds = d.subjectPersonIds;
  if (d.childSeenAlone !== null) body.childSeenAlone = d.childSeenAlone;
  if (kind === 'service' && d.inResidence !== null) body.inResidence = d.inResidence;
  if (d.travelMinutes !== null) body.travelMinutes = d.travelMinutes;
  if (d.otherPersons.length)
    body.otherPersons = d.otherPersons.map((o) => ({ name: o.name, ...(o.role ? { role: o.role } : {}) }));
  if (d.notes) body.notes = d.notes;
  return body;
}

/** A saved CCWIS note (ContactNote) back into an editable draft (corrections inside the edit window). */
export function draftFromNote(n: {
  type: string;
  purposes: string[];
  occurredAt: string;
  endedAt: string | null;
  location: string | null;
  locationCode: string | null;
  direction: string | null;
  completed: boolean;
  participantPersonIds: string[];
  subjectPersonIds: string[];
  otherPersons: { name: string; role?: string }[];
  childSeenAlone: boolean;
  inResidence?: boolean;
  travelMinutes: number | null;
  narrative: string;
  notes: RichNote | null;
}): ContactDraft {
  return {
    type: n.type,
    purposes: [...n.purposes],
    occurredAt: n.occurredAt,
    endedAt: n.endedAt,
    location: n.location ?? '',
    locationCode: n.locationCode,
    direction: n.direction,
    completed: n.completed,
    participantPersonIds: [...n.participantPersonIds],
    subjectPersonIds: [...n.subjectPersonIds],
    otherPersons: n.otherPersons.map((o) => ({ ...o })),
    childSeenAlone: n.childSeenAlone,
    inResidence: n.inResidence ?? null,
    travelMinutes: n.travelMinutes,
    notes: n.notes ?? textToRichNote(n.narrative),
  };
}

export interface ValidationContext {
  kind: CaseKind;
  /** The agency's `settings.required` list (contactSettings in the briefcase). */
  required: readonly string[];
  /** Corrected time (server time) in ms. */
  now: number;
  /** People on the case (members of a service case, participants of a CPS case). */
  memberIds: ReadonlySet<string>;
  /** CPS only: when the report was received (BEFORE_REPORT). */
  reportReceivedAt?: string | null;
  /** Current code values; a value not in its table is refused (UNKNOWN_CODE). */
  codes?: {
    'contact-type'?: readonly string[];
    'contact-purpose'?: readonly string[];
    'contact-location'?: readonly string[];
    'contact-direction'?: readonly string[];
  };
}

/** Which required fields are empty, as CCWIS's assertContactRequired works it out. */
export function missingRequired(d: ContactDraft, required: readonly string[]): ErrorDetail[] {
  const empty: Record<RequirableField, boolean> = {
    purposes: d.purposes.length === 0,
    type: !d.type,
    location: !d.locationCode,
    'end-time': !d.endedAt,
    participants: d.participantPersonIds.length === 0,
    direction: !d.direction,
    outcome: d.completed === null,
    subjects: d.subjectPersonIds.length === 0,
    notes: draftNarrative(d).length === 0,
  };
  const out: ErrorDetail[] = [];
  for (const f of CONTACT_NOTE_FIELDS) {
    if (!required.includes(f) || !empty[f]) continue;
    const [field, message] = REQUIRED_MESSAGES[f];
    out.push({ field, code: 'REQUIRED', message });
  }
  return out;
}

/**
 * Every problem the device can see before sending (MOB-VIS-02, -04, -06). The server stops at the
 * first group it meets; the device lists all so the worker can fix them at once.
 */
export function validateDraft(d: ContactDraft, ctx: ValidationContext): ErrorDetail[] {
  const errors: ErrorDetail[] = [];
  const codeCheck = (field: string, table: keyof NonNullable<ValidationContext['codes']>, values: readonly (string | null)[]) => {
    const allowed = ctx.codes?.[table];
    if (!allowed) return;
    for (const v of values)
      if (v && !allowed.includes(v)) errors.push({ field, code: 'UNKNOWN_CODE', message: MESSAGES.unknownCode(v) });
  };
  codeCheck('type', 'contact-type', [d.type]);
  codeCheck('purposes', 'contact-purpose', d.purposes);
  codeCheck('locationCode', 'contact-location', [d.locationCode]);
  if (ctx.kind === 'cps') codeCheck('direction', 'contact-direction', [d.direction]);

  errors.push(...missingRequired(d, ctx.required));

  const narrative = draftNarrative(d);
  if (narrative.length > 20000) errors.push({ field: 'notes', code: 'TOO_LONG', message: MESSAGES.tooLong });

  if (!d.occurredAt) {
    errors.push({ field: 'occurredAt', code: 'REQUIRED', message: 'Enter the start time.' });
  } else {
    const occurred = Date.parse(d.occurredAt);
    const slack = ctx.kind === 'cps' ? CPS_FUTURE_SLACK_MS : 0;
    if (occurred > ctx.now + slack)
      errors.push({
        field: 'occurredAt',
        code: 'IN_FUTURE',
        message: ctx.kind === 'cps' ? MESSAGES.cpsFuture : MESSAGES.serviceFuture,
      });
    if (d.endedAt && Date.parse(d.endedAt) < occurred)
      errors.push({ field: 'endedAt', code: 'BEFORE_START', message: MESSAGES.beforeStart });
    if (ctx.kind === 'cps' && ctx.reportReceivedAt && occurred < Date.parse(ctx.reportReceivedAt))
      errors.push({ field: 'occurredAt', code: 'BEFORE_REPORT', message: MESSAGES.beforeReport });
  }

  const people = [...d.participantPersonIds, ...d.subjectPersonIds];
  if (people.some((p) => !ctx.memberIds.has(p))) {
    errors.push(
      ctx.kind === 'service'
        ? { field: 'participantPersonIds', code: 'NOT_A_MEMBER', message: MESSAGES.notMember }
        : { field: 'participantPersonIds', code: 'NOT_ON_CASE', message: MESSAGES.notOnCase },
    );
  }

  // Finally the request schema itself, so the device never queues a body CCWIS would refuse as malformed.
  const parsed = bodySchema(ctx.kind).safeParse(toRequestBody(ctx.kind, d));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? '');
      if (errors.some((e) => e.field === field || (field === 'narrative' && e.field === 'notes'))) continue;
      errors.push({ field: field === 'narrative' ? 'notes' : field, code: 'INVALID', message: issue.message });
    }
  }
  return dedupe(errors);
}

function dedupe(errors: ErrorDetail[]): ErrorDetail[] {
  const seen = new Set<string>();
  return errors.filter((e) => {
    const k = `${e.field}|${e.code}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Parses and returns the request body, or the errors (used by the submit service and the stand-in CCWIS). */
export function parseBody(kind: CaseKind, body: unknown): { ok: true; body: ContactBody } | { ok: false; errors: ErrorDetail[] } {
  const parsed = bodySchema(kind).safeParse(body);
  if (parsed.success) return { ok: true, body: parsed.data };
  return {
    ok: false,
    errors: parsed.error.issues.map((i) => ({ field: String(i.path[0] ?? ''), code: 'INVALID', message: i.message })),
  };
}

/** CCWIS's face-to-face contact types (investigation.face-to-face-types, packages/model/src/defaults/contacts.ts). */
export const FACE_TO_FACE_TYPES: readonly string[] = ['initial-face-to-face', 'face-to-face', 'home-visit'];
/** Types that count as the monthly caseworker visit (casework.contact-visit v2). */
export const MONTHLY_VISIT_TYPES: readonly string[] = ['face-to-face', 'home-visit'];

/** May this CPS note meet the face-to-face response timer? Used to send it first (MOB-SYNC-06). */
export function mayMeetFaceToFace(kind: CaseKind, d: Pick<ContactDraft, 'type' | 'completed'>): boolean {
  return kind === 'cps' && !!d.type && FACE_TO_FACE_TYPES.includes(d.type) && d.completed !== false;
}
