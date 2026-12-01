import {
  codeTables,
  decisionField,
  type FormDefinition,
  normaliseResponse,
  subjectIds,
} from '@ccwis/engine-forms';
import type { Tx } from '../../infrastructure/unit-of-work.js';
import type { CodeTableReader } from '../../modules/config/config.api.js';
import type { FormResponses } from '../../modules/forms/forms.api.js';
import { PERSON_SENSITIVE_READ } from '../../modules/person/person.api.js';
import type { TenantCalendar } from '../../modules/platform/platform.api.js';
import { type DefinitionReader, resolveForm } from '../../modules/workflow/workflow.api.js';
import { type AssessmentPdfInput, renderAssessmentPdf } from './assessment-pdf.js';
import { isoDateIn } from './pdf-format.js';

/**
 * Increment 223: what both case modules do for `GET …/assessments/:id/pdf` once they have checked
 * the reader may see the case — load the answers and the form they were given on (its tables
 * attached), label the code values and people, render the PDF, and audit the download (an
 * assessment PDF holds case data). The caller supplies the instance's record facts.
 */
export interface AssessmentPdfDeps {
  readonly defs: DefinitionReader;
  readonly codes: CodeTableReader;
  readonly responses: FormResponses;
  readonly calendar: TenantCalendar;
}

export interface AssessmentPdfRecord {
  /** The audit's entity type and action prefix, e.g. `investigation.case` and `investigation`. */
  readonly recordType: string;
  readonly auditPrefix: 'investigation' | 'casework';
  readonly caseId: string;
  readonly caseLabel: string;
  readonly caseNumber: string;
  readonly assessmentId: string;
  readonly template: string;
  /** The code table of the case's assessment types (the title). */
  readonly templateTable: string;
  readonly formResponseId: string;
  readonly status: string;
  readonly submittedAt: string | null;
  readonly decidedAt: string | null;
  readonly worker: string | null;
  readonly supervisor: string | null;
  readonly decidedBy: string | null;
  readonly decisionNote: string | null;
  readonly reviewedOn: string | null;
  readonly supervisorSignature: string | null;
  readonly result: string | null;
  readonly history: AssessmentPdfInput['history'];
  readonly childPersonIds: readonly string[];
  /** The case's people by id (names), for person options and the people line. */
  readonly people: ReadonlyMap<string, string>;
}

/** Product default when the agency sets no `ui.layout` row `pdf-confidentiality`. */
export const CONFIDENTIALITY =
  'CONFIDENTIAL: this document contains information protected by law. Do not disclose without authorization.';

async function served(tx: Tx, defs: DefinitionReader, key: string, version: number): Promise<FormDefinition> {
  const definition = await defs
    .formAt(tx, key, version)
    .catch(async () => (await defs.form(tx, key)).definition);
  return resolveForm(tx, defs, definition);
}

/** Every code table the form labels with: fields, grid columns, the summary's rule box. */
function tablesOf(def: FormDefinition | null): string[] {
  if (!def) return [];
  const rule = def.ratingSummary?.rule?.outputs.map((o) => o.codeTable) ?? [];
  const nested = def.sections.flatMap((s) => s.fields.flatMap((f) => f.columns ?? []));
  return [
    ...new Set([...codeTables(def), ...rule, ...nested.flatMap((c) => (c.codeTable ? [c.codeTable] : []))]),
  ];
}

async function labeller(
  tx: Tx,
  codes: CodeTableReader,
  tables: readonly string[],
  people: ReadonlyMap<string, string>,
) {
  const maps = new Map<string, Map<string, string>>();
  for (const table of tables) {
    const values = await codes.values(tx, table).catch(() => []);
    maps.set(table, new Map(values.map((v) => [v.key, v.label])));
  }
  return (table: string, key: string) => maps.get(table)?.get(key) ?? people.get(key) ?? key;
}

/** The agency's confidentiality line (`ui.layout` row `pdf-confidentiality`); increment 236 reuses it. */
export async function confidentiality(tx: Tx, defs: DefinitionReader): Promise<string> {
  try {
    const value = (await defs.decide(tx, 'ui.layout', { setting: 'pdf-confidentiality' })).outputs[0]?.[
      'value'
    ];
    return typeof value === 'string' && value.trim() ? value : CONFIDENTIALITY;
  } catch {
    return CONFIDENTIALITY;
  }
}

function fileName(template: string, caseNumber: string, date: string): string {
  const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
  return `${safe(template)}-${safe(caseNumber)}-${date}.pdf`;
}

/** The PDF of one assessment, and its file name; the download is audited in the same transaction. */
export async function assessmentPdf(
  tx: Tx,
  deps: AssessmentPdfDeps,
  rec: AssessmentPdfRecord,
  caps: readonly string[],
): Promise<{ bytes: Uint8Array; filename: string }> {
  const response = await deps.responses.get(tx, rec.formResponseId).catch(() => null);
  const definition = response ? await served(tx, deps.defs, response.formKey, response.formVersion) : null;
  const answers = response && definition ? normaliseResponse(definition, response.answers) : null;
  const label = await labeller(tx, deps.codes, ['assessment-status', ...tablesOf(definition)], rec.people);
  const title = (await deps.codes.labelOf(tx, rec.templateTable, rec.template)) ?? rec.template;
  const about = rec.childPersonIds.length
    ? rec.childPersonIds
    : definition && answers
      ? subjectIds(definition, answers)
      : [];
  const timeZone = await deps.calendar.timeZone(tx);
  const decision = definition ? decisionField(definition) : undefined;
  const bytes = await renderAssessmentPdf({
    title,
    caseLabel: rec.caseLabel,
    caseNumber: rec.caseNumber,
    persons: about.map((id) => rec.people.get(id) ?? '').filter(Boolean),
    status: rec.status,
    statusLabel: label('assessment-status', rec.status),
    submittedAt: rec.submittedAt,
    decidedAt: rec.decidedAt,
    worker: rec.worker,
    supervisor: rec.supervisor,
    decidedBy: rec.decidedBy,
    supervisorComments: rec.decisionNote,
    reviewedOn: rec.reviewedOn,
    supervisorSignature: rec.supervisorSignature,
    // A decided result reads as its label in the form's decision table (e.g. a safety decision).
    result: rec.result && decision?.codeTable ? label(decision.codeTable, rec.result) : rec.result,
    history: rec.history,
    definition,
    answers,
    label,
    reveal: caps.includes(PERSON_SENSITIVE_READ),
    timeZone,
    generatedAt: tx.now,
    confidentiality: await confidentiality(tx, deps.defs),
  });
  await tx.audit({
    action: `${rec.auditPrefix}.assessment-downloaded`,
    entityType: rec.recordType,
    entityId: rec.caseId,
    after: {
      assessmentId: rec.assessmentId,
      template: rec.template,
      form: response ? `${response.formKey}@v${response.formVersion}` : null,
      format: 'pdf',
    },
  });
  return { bytes, filename: fileName(rec.template, rec.caseNumber, isoDateIn(tx.now, timeZone)) };
}
