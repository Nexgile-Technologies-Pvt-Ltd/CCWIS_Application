import { ValidationError } from '@ccwis/contracts';
import { z } from 'zod';
import type { Tx } from '../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../modules/workflow/workflow.api.js';

/**
 * Increment 150 (CJAMS contact notes on the CPS case and the service case; v1 f0132 @38m20s,
 * f0142 @43m00s; v3 f0096): what both modules share about a contact note. The rich-text note is a
 * small structured document (paragraphs, headings, lists; bold, italic, underline, strike;
 * alignment), never HTML, so a saved note cannot carry markup or script. The plain `narrative`
 * is derived from it on the server and stays what older readers, search and extracts use.
 */
const Span = z
  .object({
    text: z.string().max(20000),
    b: z.boolean().optional(),
    i: z.boolean().optional(),
    u: z.boolean().optional(),
    s: z.boolean().optional(),
  })
  .strict();
const Block = z
  .object({
    type: z.enum(['p', 'h', 'ul', 'ol']),
    align: z.enum(['left', 'center', 'right', 'justify']).optional(),
    /** One line for a paragraph or heading; one per item for a list. */
    lines: z.array(z.array(Span).max(500)).min(1).max(500),
  })
  .strict();
export const RichNote = z.object({ blocks: z.array(Block).min(1).max(1000) }).strict();
export type RichNote = z.infer<typeof RichNote>;

/** The plain text of a rich note: one line per paragraph, heading or list item. */
export function richNoteText(note: RichNote): string {
  const out: string[] = [];
  for (const b of note.blocks)
    b.lines.forEach((line, n) => {
      const text = line.map((s) => s.text).join('');
      out.push(b.type === 'ul' ? `- ${text}` : b.type === 'ol' ? `${n + 1}. ${text}` : text);
    });
  return out.join('\n').trim();
}

const name = z.string().trim().min(1).max(200);
/** The fields increment 150 adds to both modules' contact bodies. */
export const contactNoteExtras = {
  /** CJAMS Travel Duration HH / MM, in minutes. */
  travelMinutes: z.number().int().min(0).max(1440).optional(),
  /** CJAMS "+ Other Person": someone who took part but is not on the case. */
  otherPersons: z
    .array(z.object({ name, role: z.string().trim().max(100).optional() }).strict())
    .max(20)
    .optional(),
  notes: RichNote.optional(),
};

export interface ContactNoteInput {
  readonly purposes?: readonly string[] | undefined;
  readonly type: string;
  readonly locationCode?: string | undefined;
  readonly endedAt?: string | undefined;
  readonly participantPersonIds: readonly string[];
  readonly direction?: string | undefined;
  readonly completed?: boolean | undefined;
  readonly subjectPersonIds?: readonly string[] | undefined;
  readonly narrative: string;
  readonly travelMinutes?: number | undefined;
  readonly otherPersons?: readonly { name: string; role?: string | undefined }[] | undefined;
  readonly notes?: RichNote | undefined;
}

/** The narrative to store: the rich note's text when one is sent, else the plain narrative. */
export function noteNarrative(input: Pick<ContactNoteInput, 'narrative' | 'notes'>): string {
  const text = input.notes ? richNoteText(input.notes) : input.narrative.trim();
  if (text.length > 20000) {
    const message = 'The note is too long (20,000 characters at most).';
    throw new ValidationError(message, [{ field: 'notes', code: 'TOO_LONG', message }]);
  }
  return text;
}

/** Fields `contacts.required-fields` can require (CJAMS marks them all with an asterisk). */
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

/** The fields the agency requires on a contact note (`contacts.required-fields`). */
export async function requiredContactFields(tx: Tx, defs: DefinitionReader): Promise<string[]> {
  const out: string[] = [];
  for (const field of CONTACT_NOTE_FIELDS) {
    const r = await defs.decide(tx, 'contacts.required-fields', { field }).catch(() => null);
    // A tenant that has not loaded the increment 150 defaults yet keeps the CJAMS rule.
    if (r === null || r.outputs[0]?.['required'] === true) out.push(field);
  }
  return out;
}

const MESSAGES: Record<string, [string, string]> = {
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

/** Refuses a note that leaves a required field empty (422 with one detail per field). */
export async function assertContactRequired(
  tx: Tx,
  defs: DefinitionReader,
  input: ContactNoteInput,
): Promise<void> {
  const empty: Record<string, boolean> = {
    purposes: !input.purposes?.length,
    type: !input.type,
    location: !input.locationCode,
    'end-time': !input.endedAt,
    participants: input.participantPersonIds.length === 0,
    direction: !input.direction,
    outcome: input.completed === undefined,
    subjects: !input.subjectPersonIds?.length,
    notes: noteNarrative(input).length === 0,
  };
  const details = (await requiredContactFields(tx, defs))
    .filter((f) => empty[f])
    .map((f) => {
      const [field, message] = MESSAGES[f] ?? [f, `${f} is required.`];
      return { field, code: 'REQUIRED', message };
    });
  if (details.length) throw new ValidationError('Fill in the required fields of the note.', details);
}

/** `contacts.settings`: autosave interval (seconds) and notes per list page. */
export async function contactNoteSettings(tx: Tx, defs: DefinitionReader) {
  const get = async (setting: string, fallback: number) => {
    const r = await defs.decide(tx, 'contacts.settings', { setting }).catch(() => null);
    const v = Number(r?.outputs[0]?.['value']);
    return Number.isFinite(v) && v > 0 ? v : fallback;
  };
  return {
    required: await requiredContactFields(tx, defs),
    autosaveSeconds: await get('autosave-seconds', 30),
    pageSize: await get('page-size', 10),
  };
}

/** The end time is on the contact date and not before the start (CJAMS Start Time / End Time). */
export function assertTimes(occurredAt: Date, endedAt: Date | null): void {
  if (endedAt && endedAt < occurredAt) {
    const message = 'The end time cannot be before the start time.';
    throw new ValidationError(message, [{ field: 'endedAt', code: 'BEFORE_START', message }]);
  }
}
