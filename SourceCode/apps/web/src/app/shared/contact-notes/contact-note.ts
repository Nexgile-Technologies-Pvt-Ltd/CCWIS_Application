// Increment 181: framework-free entry (this file is unit tested without Angular).
import { displayZoneOption, localInputValue } from '@ccwis/design/time';

/**
 * Increment 150 (CJAMS contact notes on the CPS case and the service case): the note as both APIs
 * return it, the list's filter, search and sort, and the plain-text download. Pure functions, so
 * they are unit tested without a browser.
 */

export interface RichSpan {
  text: string;
  b?: boolean;
  i?: boolean;
  u?: boolean;
  s?: boolean;
}
export interface RichBlock {
  type: 'p' | 'h' | 'ul' | 'ol';
  align?: 'left' | 'center' | 'right' | 'justify';
  lines: RichSpan[][];
}
export interface RichNote {
  blocks: RichBlock[];
}

export interface ContactNote {
  id: string;
  contactId: string;
  type: string;
  purposes: string[];
  occurredAt: string;
  endedAt: string | null;
  location: string | null;
  locationCode: string | null;
  direction: string | null;
  completed: boolean;
  travelMinutes: number | null;
  participantPersonIds: string[];
  subjectPersonIds: string[];
  otherPersons: { name: string; role?: string }[];
  childSeenAlone: boolean;
  inResidence?: boolean;
  narrative: string;
  notes: RichNote | null;
  source: string;
  pinned: boolean;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  version: number;
  author: { name: string; unit: string | null; roles: string[] };
  editable: boolean;
  addenda: { id: string; narrative: string; createdAt: string; createdBy: string; authorName?: string }[];
}

export interface ContactNoteSettings {
  required: string[];
  autosaveSeconds: number;
  pageSize: number;
}

export const DEFAULT_SETTINGS: ContactNoteSettings = {
  required: [
    'purposes',
    'type',
    'location',
    'end-time',
    'participants',
    'direction',
    'outcome',
    'subjects',
    'notes',
  ],
  autosaveSeconds: 30,
  pageSize: 10,
};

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

/**
 * CW-ASMT-007 (client): what a contact note requires, named before Add notes is opened: the
 * contact date and start time (always) and the fields the agency's settings require.
 */
export function requiredFieldLabels(settings: Pick<ContactNoteSettings, 'required'>): string[] {
  return [
    'Contact date',
    'Start time',
    ...REQUIRED_FIELD_LABELS.filter(([f]) => settings.required.includes(f)).map(([, label]) => label),
  ];
}

/** A person the note can name: on the case, with their roles as labels. */
export interface NotePerson {
  personId: string;
  name: string;
  roles: string;
}

/** What the case page passes to the notes: where to send them and what this case offers. */
export interface ContactNotesContext {
  /** e.g. `investigation/cases/<id>` or `casework/cases/<id>` */
  basePath: string;
  /** Documents subject type of a note on this case (investigation.contact, casework.contact). */
  documentSubject: string;
  /** The source shown read-only on the note (contact-source code). */
  source: string;
  people: NotePerson[];
  /** Purposes this case offers; null for every purpose. */
  purposes: string[] | null;
  /** Product extras beyond CJAMS (federal monthly-visit measures). */
  childSeenAlone: boolean;
  inResidence: boolean;
  /** MOB-BODY-12: the case, for the body diagrams CCWIS Field recorded on its notes. */
  caseRef?: { kind: 'cps' | 'service'; id: string };
}

/** "1 Hr(s) 0 Min(s)" (CJAMS Contact Duration and Travel Duration). */
export function hoursMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || minutes < 0) return '';
  return `${Math.floor(minutes / 60)} Hr(s) ${minutes % 60} Min(s)`;
}

export function minutesBetween(from: string, to: string | null | undefined): number | null {
  if (!to) return null;
  const m = Math.round((Date.parse(to) - Date.parse(from)) / 60_000);
  return Number.isFinite(m) && m >= 0 ? m : null;
}

/** The plain text of a rich note (as the server derives the narrative). */
export function richText(note: RichNote | null | undefined, fallback = ''): string {
  if (!note) return fallback;
  const out: string[] = [];
  for (const b of note.blocks)
    b.lines.forEach((line, n) => {
      const t = line.map((s) => s.text).join('');
      out.push(b.type === 'ul' ? `- ${t}` : b.type === 'ol' ? `${n + 1}. ${t}` : t);
    });
  return out.join('\n').trim();
}

export type ListMode = 'none' | 'filter' | 'search' | 'sort';
export type SortKey = 'contact-desc' | 'contact-asc' | 'entry-desc' | 'saved-desc';

export interface ListQuery {
  type: string;
  purpose: string;
  from: string;
  to: string;
  search: string;
  sort: SortKey;
}

export const BLANK_QUERY: ListQuery = {
  type: '',
  purpose: '',
  from: '',
  to: '',
  search: '',
  sort: 'contact-desc',
};

/** The local calendar day (YYYY-MM-DD) of an instant. */
export function localDay(iso: string): string {
  return localInputValue(iso).slice(0, 10); // Increment 181: the agency's date.
}

/**
 * The notes list: filter by type, purpose and contact date; search the note, people, contact ID and
 * labels; sort. Pinned notes stay on top.
 */
export function queryNotes(
  notes: readonly ContactNote[],
  q: ListQuery,
  words: (n: ContactNote) => string,
): ContactNote[] {
  const term = q.search.trim().toLowerCase();
  const kept = notes.filter((n) => {
    if (q.type && n.type !== q.type) return false;
    if (q.purpose && !n.purposes.includes(q.purpose)) return false;
    const day = localDay(n.occurredAt);
    if (q.from && day < q.from) return false;
    if (q.to && day > q.to) return false;
    return !term || words(n).toLowerCase().includes(term);
  });
  const key: Record<SortKey, (n: ContactNote) => number> = {
    'contact-desc': (n) => -Date.parse(n.occurredAt),
    'contact-asc': (n) => Date.parse(n.occurredAt),
    'entry-desc': (n) => -Date.parse(n.createdAt),
    'saved-desc': (n) => -Date.parse(n.updatedAt),
  };
  const by = key[q.sort];
  return [...kept].sort((a, b) => Number(b.pinned) - Number(a.pinned) || by(a) - by(b));
}

/** The note as a text file (CJAMS download action on a note). */
export function noteAsText(
  n: ContactNote,
  label: (table: string, key: string) => string,
  name: (id: string) => string,
) {
  const line = (k: string, v: string) => (v ? `${k}: ${v}` : '');
  const time = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString(undefined, displayZoneOption()) : '';
  return [
    `Contact note ${n.contactId}`,
    line('Contact purpose', n.purposes.map((p) => label('contact-purpose', p)).join(', ')),
    line('Contact type', label('contact-type', n.type)),
    line('Contact location', n.locationCode ? label('contact-location', n.locationCode) : (n.location ?? '')),
    line('Start', time(n.occurredAt)),
    line('End', time(n.endedAt)),
    line('Contact duration', hoursMinutes(minutesBetween(n.occurredAt, n.endedAt))),
    line('Travel duration', hoursMinutes(n.travelMinutes)),
    line(
      'Contact was',
      [n.direction ? label('contact-direction', n.direction) : '', n.completed ? 'Completed' : 'Attempted']
        .filter(Boolean)
        .join(', '),
    ),
    line(
      'Involved persons',
      [...n.participantPersonIds.map(name), ...n.otherPersons.map((o) => o.name)].join(', '),
    ),
    line('Who is the subject of the contact', n.subjectPersonIds.map(name).join(', ')),
    line('Source', label('contact-source', n.source)),
    line('Entered by', [n.author.name, n.author.unit].filter(Boolean).join(' - ')),
    line('Date of entry', time(n.createdAt)),
    line('Last saved', time(n.updatedAt)),
    '',
    'Notes:',
    richText(n.notes, n.narrative),
    ...n.addenda.flatMap((a) => [
      '',
      `Addendum ${time(a.createdAt)}${a.authorName ? ` by ${a.authorName}` : ''}:`,
      a.narrative,
    ]),
  ]
    .filter((l, i, all) => l !== '' || (all[i - 1] ?? '') !== '')
    .join('\n');
}
