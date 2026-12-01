import { InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import type { DecisionResult, Scalar } from '@ccwis/engine-rules';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { CatalogueEntry } from './assessment-results.js';

/**
 * Increment 201: ONE assessment lifecycle for the CPS case and the service case. The two modules keep
 * their own tables and routes (module boundaries); what an assessment may do, when it is due, which
 * templates a case lists and offers, what a copy keeps, the documents checklist and the supervisor's
 * review are decided here, once, from configuration (catalogue v4, assessment.timeframes,
 * assessment.required-documents). Re-exported through workflow.api.ts.
 *
 * Statuses (A-7): draft → submitted ("Review") → approved | returned ("Rejected") → edited in place →
 * submitted again; `completed` for a template that needs no approval (A-4).
 */
export type AssessmentStatus = 'draft' | 'submitted' | 'approved' | 'returned' | 'completed';

/** Changed by the worker in place: a draft, or a rejected (returned) one. */
export const ASSESSMENT_EDITABLE: readonly string[] = ['draft', 'returned'];
/** Counts against what is due: sent, approved or completed. */
export const ASSESSMENT_DONE: readonly string[] = ['submitted', 'approved', 'completed'];
/** Counts as the last finished instance for a recurring reassessment. */
export const ASSESSMENT_FINISHED: readonly string[] = ['approved', 'completed'];

interface Decider {
  decide(tx: Tx, key: string, facts: Readonly<Record<string, Scalar>>): Promise<DecisionResult>;
}
interface DocumentFactsReader {
  facts(tx: Tx, id: string): Promise<{ readonly categoryKey?: string | undefined }>;
}

/** The status a save gives: a draft, sent for approval, or completed when no approval is needed. */
export function savedStatus(entry: Pick<CatalogueEntry, 'noApproval'>, draft: boolean): AssessmentStatus {
  if (draft) return 'draft';
  return entry.noApproval ? 'completed' : 'submitted';
}

export function assertEditable(status: string): void {
  if (!ASSESSMENT_EDITABLE.includes(status))
    throw new InvalidTransitionError('Only a draft or rejected assessment can be changed.');
}

/** A-3: offered when the template names no program area, or the case has one of them. */
export function offeredOn(entry: Pick<CatalogueEntry, 'programAreas'>, areas: readonly string[]): boolean {
  return entry.programAreas.length === 0 || entry.programAreas.some((a) => areas.includes(a));
}

export function assertOffered(entry: CatalogueEntry, areas: readonly string[]): void {
  if (offeredOn(entry, areas)) return;
  const message = 'This assessment is not offered for the program assignments on this case.';
  throw new ValidationError(message, [{ field: 'template', code: 'NOT_OFFERED', message }]);
}

/**
 * A-17: a legacy template is listed only where the case has prior instances (read-only); a licensed
 * instrument the agency has not enabled is not listed unless the case already has instances of it.
 */
export function listed(entry: Pick<CatalogueEntry, 'legacy' | 'enabled'>, instances: number): boolean {
  if (entry.legacy) return instances > 0;
  return entry.enabled || instances > 0;
}

/** Startable from the catalogue on this case: enabled, not legacy, offered for its program areas. */
export function startable(entry: CatalogueEntry, areas: readonly string[]): boolean {
  return entry.enabled && !entry.legacy && offeredOn(entry, areas);
}

/**
 * A-6: the due days and reassessment months for the case's program areas — the first
 * assessment.timeframes row matching one of the areas, else the catalogue's own values.
 */
export async function timeframesOf(
  tx: Tx,
  defs: Decider,
  entry: CatalogueEntry,
  areas: readonly string[],
): Promise<{ dueDays: number; reassessEveryMonths: number }> {
  for (const programArea of areas) {
    const out = (
      await defs
        .decide(tx, 'assessment.timeframes', { template: entry.template, programArea })
        .catch(() => null)
    )?.outputs[0];
    if (out)
      return {
        dueDays:
          out['dueDays'] === null || out['dueDays'] === undefined ? entry.dueDays : Number(out['dueDays']),
        reassessEveryMonths:
          out['reassessEveryMonths'] === null || out['reassessEveryMonths'] === undefined
            ? entry.reassessEveryMonths
            : Number(out['reassessEveryMonths']),
      };
  }
  return { dueDays: entry.dueDays, reassessEveryMonths: entry.reassessEveryMonths };
}

/** A calendar date N months after another (YYYY-MM-DD; the last day of a shorter month). */
export function addMonthsOn(on: string, months: number): string {
  const [y, m, d] = on.split('-').map(Number) as [number, number, number];
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

/** A-6: when a recurring template is due again — N months after its last finished instance. */
export function reassessmentDueOn(
  rows: readonly { status: string; decidedAt: Date | null; submittedAt: Date | null }[],
  months: number,
): string | null {
  if (months <= 0) return null;
  const finished = rows
    .filter((r) => ASSESSMENT_FINISHED.includes(r.status))
    .map((r) => (r.decidedAt ?? r.submittedAt)?.toISOString().slice(0, 10))
    .filter((d): d is string => !!d)
    .sort();
  const last = finished.at(-1);
  return last ? addMonthsOn(last, months) : null;
}

/** A-18: one document of a template's documents checklist. */
export interface RequiredDocument {
  readonly document: string;
  readonly label: string;
  /** A document-category key: the upload's default category and what satisfies the item. */
  readonly category: string;
  readonly required: boolean;
}

export async function requiredDocuments(
  tx: Tx,
  defs: Decider,
  template: string,
): Promise<RequiredDocument[]> {
  const out = await defs.decide(tx, 'assessment.required-documents', { template }).catch(() => null);
  return (out?.outputs ?? []).map((o) => ({
    document: String(o['document'] ?? ''),
    label: String(o['label'] ?? ''),
    category: String(o['category'] ?? ''),
    required: o['required'] === true,
  }));
}

/**
 * A-18: the documents attached from the form are the case's own; a submission (not a draft) needs a
 * document of each required category.
 */
export async function checkedDocuments(
  tx: Tx,
  defs: Decider,
  documents: DocumentFactsReader,
  input: {
    template: string;
    documentIds: readonly string[];
    caseDocumentIds: readonly string[];
    draft: boolean;
  },
): Promise<string[]> {
  const ids = [...new Set(input.documentIds)];
  if (ids.some((id) => !input.caseDocumentIds.includes(id))) {
    const message = 'Attach documents of this case only.';
    throw new ValidationError(message, [{ field: 'documentIds', code: 'INVALID', message }]);
  }
  if (input.draft) return ids;
  const required = (await requiredDocuments(tx, defs, input.template)).filter((d) => d.required);
  if (!required.length) return ids;
  const categories = await Promise.all(ids.map(async (id) => (await documents.facts(tx, id)).categoryKey));
  const missing = required.filter((r) => !categories.includes(r.category));
  if (missing.length)
    throw new ValidationError(
      'Attach the required documents.',
      missing.map((m) => ({ field: 'documentIds', code: 'REQUIRED', message: `Please attach ${m.label}` })),
    );
  return ids;
}

/**
 * A-8: what a copy keeps — every answer except signatures and the date-times the form stamps now
 * (they belong to the new instance).
 */
export function copiedAnswers(definition: FormDefinition, answers: FormResponse): FormResponse {
  const drop = new Set(
    definition.sections
      .flatMap((s) => s.fields)
      .filter((f) => f.type === 'signature' || f.prefill === 'now')
      .map((f) => f.key),
  );
  return Object.fromEntries(Object.entries(answers).filter(([k]) => !drop.has(k)));
}

/** A-10: the supervisor's review on the record (both cases). */
export interface AssessmentReviewInput {
  readonly status?: 'accepted' | 'rejected' | undefined;
  readonly comments?: string | undefined;
  readonly signature?: string | undefined;
  readonly reviewedOn?: string | undefined;
}

export function assertReview(
  entry: Pick<CatalogueEntry, 'reviewedDate'>,
  input: AssessmentReviewInput,
): void {
  const problems = [];
  if (!input.status)
    problems.push({ field: 'status', code: 'REQUIRED', message: 'Please select Assessment Status' });
  if (entry.reviewedDate && input.status === 'accepted' && !input.reviewedOn)
    problems.push({
      field: 'reviewedOn',
      code: 'REQUIRED',
      message: 'Please select Supervisor Reviewed Date',
    });
  if (problems.length) throw new ValidationError('Please Enter All Required Fields', problems);
}

/**
 * A-13: where an assessment opens — its case page with the instance open. The approval inbox
 * (increment 202) links an assessment approval here.
 */
export function assessmentLink(
  recordType: 'investigation.case' | 'casework.service-case',
  caseId: string,
  assessmentId: string,
): string {
  const base = recordType === 'investigation.case' ? '/app/investigation/cases/' : '/app/casework/cases/';
  return `${base}${caseId}?assessment=${encodeURIComponent(assessmentId)}`;
}

/** An instance as the catalogue counts it. */
export interface InstanceFacts {
  readonly template: string;
  readonly status: string;
  readonly decidedAt: Date | null;
  readonly submittedAt: Date | null;
}

/**
 * A-2, A-3, A-6, A-17: the catalogue a case lists — each listed template with its entry, whether
 * it is offered (startable) on the case, its timeframes for the case's program areas, how many
 * instances it has, the last one's status and when a recurring one is due again. `instances` are
 * the case's (not deleted), newest first.
 */
export async function catalogueFor(
  tx: Tx,
  defs: Decider & { readonly entry: (tx: Tx, template: string) => Promise<CatalogueEntry | null> },
  templates: readonly string[],
  areas: readonly string[],
  instances: readonly InstanceFacts[],
) {
  const out = [];
  for (const template of templates) {
    const entry = await defs.entry(tx, template);
    const mine = instances.filter((i) => i.template === template);
    if (!entry || !listed(entry, mine.length)) continue;
    const times = await timeframesOf(tx, defs, entry, areas);
    out.push({
      ...entry,
      dueDays: times.dueDays,
      reassessEveryMonths: times.reassessEveryMonths,
      offered: startable(entry, areas),
      count: mine.length,
      lastStatus: mine[0]?.status ?? null,
      /** A-18: the template's documents checklist. */
      documents: await requiredDocuments(tx, defs, template),
      reassessOn: mine.some((i) => i.status === 'submitted')
        ? null
        : reassessmentDueOn(mine, times.reassessEveryMonths),
    });
  }
  return out;
}

/**
 * A-7, A-8: an assessment's own events from the case's history (who changed it, when, to what).
 * Increment 223: a PDF download is audited but changes nothing, so it is not a history row.
 */
export function assessmentHistory(
  history: readonly {
    at: string;
    action: string;
    actorId: string;
    detail: Readonly<Record<string, unknown>> | null;
  }[],
  prefix: 'investigation.assessment-' | 'casework.assessment-',
  assessmentId: string,
  names: Readonly<Record<string, string>>,
) {
  return history
    .filter(
      (h) =>
        h.action.startsWith(prefix) &&
        h.action !== `${prefix}downloaded` &&
        h.detail?.['assessmentId'] === assessmentId,
    )
    .map((h) => ({ at: h.at, by: names[h.actorId] ?? 'System', status: h.action.slice(prefix.length) }));
}
