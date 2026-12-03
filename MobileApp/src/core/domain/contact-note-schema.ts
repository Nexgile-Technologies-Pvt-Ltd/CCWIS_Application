import { z } from 'zod';

/**
 * Exact copies of CCWIS's contact-note request schemas (Project Documentation §9.1 and §9.4). They
 * live in the API controllers, not in @ccwis/contracts, so the app keeps a copy and
 * `contact-note-schema.test.ts` fails if a copy differs from the server source:
 * - shared parts: SourceCode/apps/api/src/common/contact-note.ts
 * - service case: SourceCode/apps/api/src/modules/casework/internal/contact.controller.ts
 * - CPS case: SourceCode/apps/api/src/modules/investigation/internal/investigation-contact-notes.controller.ts
 * Text between the `copy:` markers is compared with the server text, ignoring comments and spacing.
 */

// copy:rich-note begin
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
// copy:rich-note end

/** The plain text of a rich note: one line per paragraph, heading or list item (contact-note.ts). */
export function richNoteText(note: RichNote): string {
  const out: string[] = [];
  for (const b of note.blocks)
    b.lines.forEach((line, n) => {
      const text = line.map((s) => s.text).join('');
      out.push(b.type === 'ul' ? `- ${text}` : b.type === 'ol' ? `${n + 1}. ${text}` : text);
    });
  return out.join('\n').trim();
}

// copy:extras begin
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
// copy:extras end

const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
const text = (max: number) => z.string().trim().max(max);

// copy:service-body begin
const ContactBody = z
  .object({
    type: code,
    // Increment 122 (CJAMS contact notes): several purposes; `purpose` alone still works.
    purpose: code.optional(),
    purposes: z.array(code).max(10).optional(),
    occurredAt: z.string().datetime({ offset: true }),
    endedAt: z.string().datetime({ offset: true }).optional(),
    location: text(200).optional(),
    locationCode: code.optional(),
    direction: z.enum(['initiated', 'received']).optional(),
    completed: z.boolean().optional(),
    participantPersonIds: z.array(z.string().uuid()).min(1),
    subjectPersonIds: z.array(z.string().uuid()).max(50).optional(),
    childSeenAlone: z.boolean().optional(),
    inResidence: z.boolean().optional(),
    narrative: text(20000).min(1),
    // Increment 150 (CJAMS contact notes): travel duration, other persons, rich-text notes.
    ...contactNoteExtras,
  })
  .refine((b) => Boolean(b.purpose) || Boolean(b.purposes?.length), {
    message: 'Choose at least one purpose.',
    path: ['purposes'],
  });
const ReviseBody = z.object({ narrative: text(20000).min(1) });
// copy:service-body end

/** Service-case contact body (POST and PUT /casework/cases/:id/contacts). */
export const ServiceContactBody = ContactBody;
export type ServiceContactBody = z.infer<typeof ServiceContactBody>;
export const ContactReviseBody = ReviseBody;

// copy:cps-body begin
/** A contact note on a CPS case (increment 89; increment 150 adds travel, other persons and rich notes). */
export const CpsContactBody = z.object({
  type: code,
  occurredAt: z.string().datetime({ offset: true }),
  location: text(200).optional(),
  participantPersonIds: z.array(z.string().uuid()).min(1),
  childSeenAlone: z.boolean().optional(),
  narrative: text(20000).min(1),
  // Increment 89 (CJAMS contact notes).
  purposes: z.array(code).max(20).optional(),
  locationCode: code.optional(),
  endedAt: z.string().datetime({ offset: true }).optional(),
  direction: code.optional(),
  completed: z.boolean().optional(),
  subjectPersonIds: z.array(z.string().uuid()).max(30).optional(),
  ...contactNoteExtras,
});
// copy:cps-body end
export type CpsContactBody = z.infer<typeof CpsContactBody>;

export type CaseKind = 'cps' | 'service';
export type ContactBody = ServiceContactBody | CpsContactBody;

export function bodySchema(kind: CaseKind) {
  return kind === 'cps' ? CpsContactBody : ServiceContactBody;
}
