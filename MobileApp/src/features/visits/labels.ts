/**
 * The visit form's words (MOB-VIS-01, MOB-VIS-02). Labels, hints and messages are CCWIS's own, copied
 * from the web contact-note form so a worker sees the same form on the phone:
 * - SourceCode/apps/web/src/app/shared/contact-notes/contact-note-form.component.html (labels, hints, errors)
 * - SourceCode/apps/web/src/app/shared/contact-notes/contact-note.ts (REQUIRED_FIELD_LABELS,
 *   contactFieldLabel, requiredFieldLabels, hoursMinutes, minutesBetween)
 * - SourceCode/apps/web/src/app/shared/labels.ts (personName)
 * Words the web does not have (Start and End buttons, local save, submit) are marked "Design".
 */

/** The form's fields, in form order. `date` and `start` are always required (CW-ASMT-007). */
export type FormField =
  | 'purposes'
  | 'type'
  | 'location'
  | 'place'
  | 'date'
  | 'start'
  | 'end-time'
  | 'travel'
  | 'participants'
  | 'others'
  | 'subjects'
  | 'direction'
  | 'outcome'
  | 'childSeenAlone'
  | 'inResidence'
  | 'notes';

export const FIELD_LABELS: Readonly<Record<FormField, string>> = {
  purposes: 'Contact purpose',
  type: 'Contact type',
  location: 'Contact location',
  place: 'Address or place details',
  date: 'Contact date',
  start: 'Start time',
  'end-time': 'End time',
  travel: 'Travel duration',
  participants: 'Involved persons',
  others: 'Other person',
  subjects: 'Who is the subject of the contact?',
  direction: 'Contact was initiated/received',
  outcome: 'Contact was attempted/completed',
  childSeenAlone: 'The child was seen alone',
  inResidence: 'The visit was where the child lives',
  notes: 'Notes',
};

export const TEXT = {
  headingNew: 'Add notes',
  headingEdit: 'Edit notes',
  headingView: 'View notes',
  sectionContact: 'Contact',
  sectionPeople: 'People and notes',
  required: '(required)',
  select: 'Select',
  duration: 'Contact duration',
  hours: 'Hours',
  minutes: 'Minutes',
  otherName: "Other person's name",
  otherRole: 'Role or relationship',
  addOther: 'Other person',
  removeOther: 'Remove',
  subjectsHint: 'The people this note is about.',
  attempted: 'Attempted',
  completed: 'Completed',
  source: 'Source',
  role: 'Role',
  unknownPerson: 'Unknown person',
  // Design (MOB-VIS-03, -04, -07): the phone saves on every change and sends on submit.
  startNow: 'Start visit',
  endNow: 'End visit',
  submit: 'Submit',
  submitProblem: 'The note was not submitted',
  savedOnDevice: 'Saved on this device',
  queued: 'Submitted. It will send when CCWIS is reachable.',
  sending: 'Sending to CCWIS',
  synced: 'In CCWIS',
  attention: 'Needs attention',
  correct: 'Correct the note',
  correctUntil: (until: string) => `You can correct this note until ${until}.`,
  addendum: 'Add an addendum',
  addendumHint: 'The 24-hour edit window has passed. Corrections are added as an addendum.',
  addendumLabel: 'Addendum',
  submitAddendum: 'Submit addendum',
  discard: 'Delete draft',
  dateHint: 'For example 12/03/2026',
  timeHint: 'For example 2:30 PM',
  badDate: 'Enter a date like 12/03/2026.',
  badTime: 'Enter a time like 2:30 PM.',
  badTravel: 'Enter whole hours (0 to 24) and minutes (0 to 59).',
  otherNameRequired: "Enter the other person's name.",
  othersLimit: 'A note can list up to 20 other persons.',
} as const;

/** CCWIS's messages for the date and start time, which the web form always requires. */
export const ALWAYS_REQUIRED_MESSAGES = {
  date: 'Enter the contact date.',
  start: 'Enter the start time.',
} as const;

/** CW-ASMT-007: the form's names for the fields `contacts.required-fields` can require, in form order. */
const REQUIRED_FIELD_LABELS: readonly [field: string, label: string][] = [
  ['purposes', 'Contact purpose'],
  ['type', 'Contact type'],
  ['location', 'Contact location'],
  ['end-time', 'End time'],
  ['participants', 'Involved persons'],
  ['subjects', 'Who is the subject of the contact?'],
  ['direction', 'Contact was initiated/received'],
  ['outcome', 'Contact was attempted/completed'],
  ['notes', 'Notes'],
];

/** CW-ASMT-007: the form's name for a field it checks on Save (date, start and the settings' fields). */
export function contactFieldLabel(field: string): string {
  if (field === 'date') return 'Contact date';
  if (field === 'start') return 'Start time';
  return REQUIRED_FIELD_LABELS.find(([f]) => f === field)?.[1] ?? field;
}

/** CW-ASMT-007: what a contact note requires: the date and start time, then the agency's fields. */
export function requiredFieldLabels(required: readonly string[]): string[] {
  return ['Contact date', 'Start time', ...REQUIRED_FIELD_LABELS.filter(([f]) => required.includes(f)).map(([, l]) => l)];
}

/** CW-ASMT-007: the message shown when required fields are empty, naming them in form order. */
export function missingFieldsMessage(missing: readonly string[]): string {
  const order = ['purposes', 'type', 'location', 'date', 'start', 'end-time', 'participants', 'subjects', 'direction', 'outcome', 'notes'];
  const labels = order.filter((f) => missing.includes(f)).map(contactFieldLabel);
  return `Fill in the required fields: ${labels.join(', ')}.`;
}

/** "1 Hr(s) 0 Min(s)" (CJAMS Contact Duration and Travel Duration). */
export function hoursMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || minutes < 0) return '';
  return `${Math.floor(minutes / 60)} Hr(s) ${minutes % 60} Min(s)`;
}

export function minutesBetween(from: string | null | undefined, to: string | null | undefined): number | null {
  if (!from || !to) return null;
  const m = Math.round((Date.parse(to) - Date.parse(from)) / 60_000);
  return Number.isFinite(m) && m >= 0 ? m : null;
}

export function personName(p: { givenName: string; familyName: string } | null | undefined): string {
  return p ? `${p.givenName} ${p.familyName}` : TEXT.unknownPerson;
}

/**
 * Which form field a CCWIS error detail belongs to, so the server's message shows beside the field
 * (Spec, tech §12.1 "422 with field details: the server's message beside the field"). Unknown
 * fields (If-Match, contactId) show at the top of the form.
 */
export function formFieldOf(errorField: string | undefined): FormField | 'form' {
  switch (errorField) {
    case 'purposes':
    case 'purpose':
      return 'purposes';
    case 'type':
      return 'type';
    case 'locationCode':
      return 'location';
    case 'location':
      return 'place';
    case 'occurredAt':
      return 'start';
    case 'endedAt':
      return 'end-time';
    case 'travelMinutes':
      return 'travel';
    case 'participantPersonIds':
      return 'participants';
    case 'otherPersons':
      return 'others';
    case 'subjectPersonIds':
      return 'subjects';
    case 'direction':
      return 'direction';
    case 'completed':
      return 'outcome';
    case 'childSeenAlone':
      return 'childSeenAlone';
    case 'inResidence':
      return 'inResidence';
    case 'notes':
    case 'narrative':
      return 'notes';
    default:
      return 'form';
  }
}
