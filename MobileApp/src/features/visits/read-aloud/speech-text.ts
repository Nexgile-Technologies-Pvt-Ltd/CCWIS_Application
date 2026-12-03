import type { CodeValue, IntakeSummary } from '@/core/api/types';
import type { ContactDraft } from '@/core/domain/contact-note-rules';
import { richNoteToText } from '@/core/domain/contact-note-rules';
import { formatDateTime } from '@/core/util/time';
import { hoursMinutes, minutesBetween } from '../labels';
import { labelOf } from '../form-model';

/**
 * MOB-VIS-09: the text read aloud for a note and for a report. A note is read in the order and with
 * the labels of CCWIS's own text version of a note (noteAsText in
 * SourceCode/apps/web/src/app/shared/contact-notes/contact-note.ts); list markers are left out so
 * they are not spoken.
 */

export interface NoteSpeechInput {
  readonly draft: ContactDraft;
  readonly contactNumber: string | null;
  readonly author: string | null;
  readonly addenda: readonly { narrative: string; createdAt: string; authorName?: string }[];
}

export interface SpeechLabels {
  readonly codes: {
    readonly 'contact-type': readonly CodeValue[];
    readonly 'contact-purpose': readonly CodeValue[];
    readonly 'contact-location': readonly CodeValue[];
    readonly 'contact-direction': readonly CodeValue[];
  };
  /** Person id to name. */
  name(personId: string): string;
  timeZone: string;
}

const line = (k: string, v: string) => (v ? `${k}: ${v}.` : '');

/** Plain notes for listening: "- " and "1. " markers dropped. */
export function spokenNotes(text: string): string {
  return text
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-•*]|\d+[.)])\s+/, '').trim())
    .filter(Boolean)
    .join('\n');
}

export function noteSpeechText(n: NoteSpeechInput, l: SpeechLabels): string {
  const d = n.draft;
  const time = (iso: string | null) => (iso ? formatDateTime(Date.parse(iso), l.timeZone) : '');
  const people = [...d.participantPersonIds.map(l.name), ...d.otherPersons.map((o) => o.name).filter(Boolean)];
  const parts = [
    n.contactNumber ? `Contact note ${n.contactNumber}.` : 'Contact note.',
    line('Contact purpose', d.purposes.map((p) => labelOf(l.codes['contact-purpose'], p)).join(', ')),
    line('Contact type', labelOf(l.codes['contact-type'], d.type)),
    line('Contact location', d.locationCode ? labelOf(l.codes['contact-location'], d.locationCode) : d.location),
    line('Start', time(d.occurredAt)),
    line('End', time(d.endedAt)),
    line('Contact duration', hoursMinutes(minutesBetween(d.occurredAt, d.endedAt))),
    line('Travel duration', hoursMinutes(d.travelMinutes)),
    line(
      'Contact was',
      [d.direction ? labelOf(l.codes['contact-direction'], d.direction) : '', d.completed === null ? '' : d.completed ? 'Completed' : 'Attempted']
        .filter(Boolean)
        .join(', '),
    ),
    line('Involved persons', people.join(', ')),
    line('Who is the subject of the contact', d.subjectPersonIds.map(l.name).join(', ')),
    line('Entered by', n.author ?? ''),
    'Notes:',
    spokenNotes(richNoteToText(d.notes)),
    ...n.addenda.flatMap((a) => [`Addendum ${time(a.createdAt)}${a.authorName ? ` by ${a.authorName}` : ''}:`, spokenNotes(a.narrative)]),
  ];
  return parts.filter(Boolean).join('\n');
}

/** A CPS report's intake summary (MOB-SUM-05), read aloud. */
export function intakeSummarySpeechText(s: IntakeSummary, timeZone: string): string {
  return [
    `Report ${s.reportNumber}.`,
    line('Received', formatDateTime(Date.parse(s.receivedAt), timeZone)),
    line('Response', s.responseLabel ?? ''),
    ...s.allegations.map((a) => `Allegation: ${a.victimName}, ${a.maltreatment}${a.maltreatorName ? `, ${a.maltreatorName}` : ''}.`),
    s.narrative ?? '',
  ]
    .filter(Boolean)
    .join('\n');
}
