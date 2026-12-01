import {
  HEALTH_SUBSECTIONS,
  type HealthFieldDef,
  healthFieldRequired,
  healthFieldShown,
  type HealthSubsectionDef,
  healthSubsection,
  healthTypeFor,
  MEDICATION_SYSTEM_FIELDS,
  ValidationError,
} from '@ccwis/contracts';
import { z, type ZodTypeAny } from 'zod';
import { assertCodes, type CodeTableReader } from '../../config/config.api.js';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { DOCUMENT_SUBJECTS, type DocumentFacts } from '../../documents/documents.api.js';

/**
 * Person profile › Health sub-sections (spec C-2.5, part B §B9; increments 216–218): one health
 * record per entry, its own fields in `details.<kind>` and the shared ones in the record columns.
 * The body and the rules come from the sub-section definitions in `@ccwis/contracts`, which the web
 * draws its grids and forms from: required and conditional answers, code tables, dates not in the
 * future (an appointment may be), and uploaded documents (category `medical`, about this person).
 */
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const code = z.string().trim().min(1).max(64);
const yesNo = z.enum(['yes', 'no']);

/** The documents module category of a health upload (the psychotropic consent, prescriptions). */
export const HEALTH_DOCUMENT_CATEGORY = 'medical';

function fieldSchema(f: HealthFieldDef): ZodTypeAny {
  switch (f.kind) {
    case 'text':
      return z.string().trim().max(200);
    case 'textarea':
      return z.string().trim().max(2000);
    case 'date':
      return isoDate;
    case 'time':
      return z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM');
    case 'code':
      return code;
    case 'yes-no':
      return yesNo;
    case 'yes-no-unknown':
      return z.enum(['yes', 'no', 'unknown']);
    case 'number':
      return z.number().int().min(0).max(100_000);
    case 'bool':
      return z.boolean();
    case 'document':
      return z.string().uuid();
  }
}

export const MedicationRefillBody = z
  .object({
    refilledOn: isoDate,
    quantity: z.number().int().min(1).max(10_000).optional(),
    pharmacy: z.string().trim().max(200).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

function detailsSchema(def: HealthSubsectionDef) {
  const shape: Record<string, ZodTypeAny> = {};
  for (const f of def.fields) if (!f.column) shape[f.key] = fieldSchema(f).nullish();
  if (def.kind === 'medication') {
    shape['refills'] = z.array(MedicationRefillBody).max(500).optional();
    shape['changedFromId'] = z.string().uuid().optional();
    shape['changedToId'] = z.string().uuid().optional();
    shape['stopReason'] = code.optional();
  }
  return z.object(shape).strict();
}

/** `details.<kind>` bodies of every defined sub-section (hospitalization has its own, increment 230). */
export const SUBSECTION_DETAIL_BODIES: Record<string, ZodTypeAny> = Object.fromEntries(
  HEALTH_SUBSECTIONS.map((d) => [d.kind, detailsSchema(d).optional()]),
);

/** The sub-section kind a body's details describe (none for hospitalization or no details). */
export function subsectionKind(details: Record<string, unknown> | undefined): string | null {
  if (!details) return null;
  const kinds = Object.keys(details).filter((k) => k !== 'hospitalization' && details[k] !== undefined);
  if (kinds.length > 1)
    throw new ValidationError('A health record describes one sub-section.', [
      { field: 'details', code: 'ONE_KIND', message: 'Send the details of one sub-section' },
    ]);
  return kinds[0] ?? null;
}

const empty = (v: unknown) => v === undefined || v === null || v === '';
const path = (def: HealthSubsectionDef, f: HealthFieldDef) => `details.${def.kind}.${f.key}`;

/** Reads a document's facts (the documents module port), for the upload checks. */
export type HealthDocuments = (tx: Tx, id: string) => Promise<DocumentFacts>;

export interface SubsectionInput {
  readonly body: Record<string, unknown>;
  readonly personId: string;
  readonly today: string;
  readonly current?: Record<string, unknown> | undefined;
}

/** Checks a sub-section entry and returns the record values to store (type, columns, details). */
export async function prepareSubsection(
  tx: Tx,
  codes: CodeTableReader,
  documents: HealthDocuments | undefined,
  kind: string,
  { body, personId, today, current }: SubsectionInput,
): Promise<Record<string, unknown>> {
  const def = healthSubsection(kind);
  if (!def)
    throw new ValidationError('Unknown health sub-section.', [
      { field: 'details', code: 'UNKNOWN_KIND', message: `No health sub-section "${kind}"` },
    ]);
  const details = { ...((body['details'] as Record<string, Record<string, unknown>>)[kind] ?? {}) };
  const values: Record<string, unknown> = { ...details };
  for (const f of def.fields) if (f.column) values[f.key] = body[f.column];
  const out: Record<string, unknown> = { ...body };
  const missing: { field: string; code: string; message: string }[] = [];
  for (const f of def.fields) {
    if (!healthFieldShown(f, values)) {
      if (f.column) out[f.column] = f.kind === 'bool' ? false : null;
      else delete details[f.key];
      continue;
    }
    const v = values[f.key];
    if (healthFieldRequired(f, values) && empty(v))
      missing.push({ field: path(def, f), code: 'REQUIRED', message: `Enter ${f.label.toLowerCase()}.` });
    if (f.kind === 'date' && typeof v === 'string' && !f.future && v > today)
      missing.push({
        field: path(def, f),
        code: 'IN_FUTURE',
        message: `${f.label} cannot be in the future.`,
      });
  }
  if (missing.length) throw new ValidationError(missing[0]?.message ?? 'Check the answers.', missing);
  await assertCodes(
    tx,
    codes,
    def.fields
      .filter((f) => f.kind === 'code' && !f.column && f.table)
      .map((f) => ({ field: path(def, f), table: f.table ?? '', value: (details[f.key] as string) ?? null })),
  );
  for (const f of def.fields.filter((x) => x.kind === 'document')) {
    const id = details[f.key];
    if (typeof id === 'string') await assertHealthDocument(tx, documents, id, personId, path(def, f));
  }
  if (def.kind === 'medication') keepSystemFields(details, current);
  for (const k of Object.keys(details)) if (empty(details[k])) delete details[k];
  out['type'] = healthTypeFor(def, values);
  if (def.match === 'no-afcars') out['afcarsCondition'] = null;
  out['details'] = { [kind]: details };
  if (empty(out['description'])) out['description'] = await describe(tx, codes, def, values);
  return out;
}

/**
 * The refill and change history is written only by the refill and change actions: whatever a form
 * body says about it is dropped, and an edit keeps what is stored (an add has nothing to keep).
 */
function keepSystemFields(
  details: Record<string, unknown>,
  current: Record<string, unknown> | undefined,
): void {
  const stored = ((current?.['details'] as Record<string, Record<string, unknown>> | undefined)?.[
    'medication'
  ] ?? {}) as Record<string, unknown>;
  for (const k of MEDICATION_SYSTEM_FIELDS) {
    if (stored[k] !== undefined) details[k] = stored[k];
    else delete details[k];
  }
}

/** An upload a health entry names: a finished `medical` document about this person. */
export async function assertHealthDocument(
  tx: Tx,
  documents: HealthDocuments | undefined,
  id: string,
  personId: string,
  field: string,
): Promise<void> {
  const refuse = (c: string, m: string) => new ValidationError(m, [{ field, code: c, message: m }]);
  if (!documents) throw refuse('NO_DOCUMENTS', 'Documents cannot be checked here.');
  const facts = await documents(tx, id).catch(() => null);
  if (
    !facts ||
    facts.categoryKey !== HEALTH_DOCUMENT_CATEGORY ||
    facts.subjectType !== DOCUMENT_SUBJECTS.person ||
    facts.subjectId !== personId
  )
    throw refuse('NOT_A_HEALTH_DOCUMENT', 'Upload the document for this person as a medical record.');
  if (!facts.completed) throw refuse('NOT_COMPLETED', 'The upload is not finished.');
}

/** The record's description: the sub-section and its grid values, with labels, not codes. */
async function describe(
  tx: Tx,
  codes: CodeTableReader,
  def: HealthSubsectionDef,
  values: Record<string, unknown>,
): Promise<string> {
  const parts: string[] = [];
  for (const c of def.columns) {
    const f = def.fields.find((x) => x.key === c.field);
    const v = values[c.field];
    if (!f || empty(v)) continue;
    if (f.kind === 'code' && f.table) parts.push((await codes.labelOf(tx, f.table, String(v))) ?? String(v));
    else if (f.kind === 'yes-no' || f.kind === 'yes-no-unknown')
      parts.push(`${f.label.toLowerCase()} ${String(v)}`);
    else parts.push(String(v));
  }
  return `${def.label}: ${parts.join(' · ') || 'recorded'}`.slice(0, 500);
}
