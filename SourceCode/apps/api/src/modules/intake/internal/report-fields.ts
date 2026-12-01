import { ValidationError } from '@ccwis/contracts';
import { richTextToPlain, sanitizeRichText } from '../../../common/rich-text.js';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, type CodeTableReader } from '../../config/config.api.js';
import { anchorLevel, type OrgUnitReader } from '../../platform/platform.api.js';
import type { FormResponses } from '../../forms/forms.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { purposeFields, type PurposeFields, reportWorkflowFor } from './report-config.js';
import type { ReportRow } from './report.store.js';

/**
 * Increment 148 (CJAMS intake Narrative and Decision tabs, video fidelity): the fields a purpose
 * shows and requires (`intake.purpose-fields`), the rich-text narrative and History Clearance
 * Information, the jurisdiction list, and the Decision grid (one row per request sub-type).
 */
export interface NarrativePatch {
  readonly narrative?: string | null | undefined;
  readonly narrativeHtml?: string | null | undefined;
  readonly historyClearanceInfo?: string | null | undefined;
}

/** The draft fields a PATCH changes (moved from report.service.ts in increment 148). */
export interface DraftPatch extends NarrativePatch {
  readonly channel?: string | undefined;
  readonly receivedAt?: string | undefined;
  readonly reporterName?: string | null | undefined;
  readonly reporterRelationship?: string | null | undefined;
  readonly reporterMandated?: boolean | undefined;
  readonly anonymous?: boolean | undefined;
  readonly reporterRole?: string | null | undefined;
  readonly reporterUnknown?: boolean | undefined;
  readonly acknowledgementLetter?: boolean | undefined;
  readonly incidentDateApproximate?: boolean | undefined;
  readonly restricted?: boolean | undefined;
  readonly reporterDetails?: Readonly<Record<string, string | null | undefined>> | null | undefined;
  readonly incidentDate?: string | null | undefined;
  readonly incidentLocation?: string | null | undefined;
  /** CPS-012: the street address of the alleged incident. */
  readonly incidentAddress?: string | null | undefined;
  /** CPS-021: the Decision tab's Status and recommendation per sub-type, saved before submit. */
  readonly workerStatus?: string | undefined;
  readonly intakeRecommendations?: Record<string, string> | undefined;
  readonly county?: string | null | undefined;
  readonly immediateCriteria?: string[] | undefined;
  readonly childFatality?: boolean | undefined;
  readonly traffickingConcern?: boolean | undefined;
  readonly providerInvolved?: boolean | undefined;
}

/**
 * The columns a narrative patch changes. Rich text is sanitised and its plain text kept in
 * `narrative` (lists, read-aloud, print and other modules read it); a plain narrative (older
 * clients) clears the formatted copy. The last-updated time moves only when the text changes.
 */
export function narrativeChanges(row: ReportRow, patch: NarrativePatch, now: Date): Partial<ReportRow> {
  const changes: Partial<ReportRow> = {};
  if (patch.narrativeHtml !== undefined) {
    const html = sanitizeRichText(patch.narrativeHtml);
    changes.narrativeHtml = html;
    changes.narrative = html ? richTextToPlain(html) : null;
  } else if (patch.narrative !== undefined) {
    changes.narrative = patch.narrative?.trim() || null;
    changes.narrativeHtml = null;
  }
  if (
    'narrative' in changes &&
    ((changes.narrative ?? null) !== (row.narrative ?? null) ||
      (changes.narrativeHtml ?? null) !== (row.narrativeHtml ?? null))
  )
    changes.narrativeUpdatedAt = now;
  if (patch.historyClearanceInfo !== undefined)
    changes.historyClearanceInfo = sanitizeRichText(patch.historyClearanceInfo);
  return changes;
}

/** The agency's jurisdictions: its units at the anchor level (the county by default), by name. */
export async function jurisdictions(tx: Tx, units: OrgUnitReader): Promise<string[]> {
  const anchor = anchorLevel(await units.levels(tx));
  return [...new Set((await units.all(tx)).filter((u) => u.level === anchor).map((u) => u.name))].sort(
    (a, b) => a.localeCompare(b),
  );
}

/**
 * The checks on a patch that depend on the purpose and the agency: an anonymous reporter only where
 * the purpose offers one, and a jurisdiction from the agency's list (when it has one).
 */
export async function assertPatchFields(
  tx: Tx,
  defs: DefinitionReader,
  units: OrgUnitReader,
  row: ReportRow,
  patch: { anonymous?: boolean | undefined; county?: string | null | undefined },
): Promise<void> {
  if (patch.anonymous && !(await purposeFields(tx, defs, row.purpose)).anonymousReporter) {
    const message = 'An anonymous reporter is not offered for this purpose.';
    throw new ValidationError(message, [{ field: 'anonymous', code: 'INVALID', message }]);
  }
  if (patch.county && patch.county !== row.county) {
    const list = await jurisdictions(tx, units);
    if (list.length && !list.includes(patch.county)) {
      const message = 'Choose a jurisdiction from the list.';
      throw new ValidationError(message, [{ field: 'county', code: 'INVALID', message }]);
    }
  }
}

/** One row of the CJAMS Decision grid: the sub-type and the code table that names it. */
export interface DecisionRow {
  readonly subType: string;
  readonly codeTable: string;
  readonly recommendation: string | null;
}

/**
 * The Decision grid's rows: the CPS response type (the screening pathway, "IR"), each request type
 * a details field holds (RFS: "In Home Services"), or the purpose itself.
 */
export function decisionRows(
  row: ReportRow,
  fields: PurposeFields,
  details: Readonly<Record<string, unknown>> | null,
  detailsCodeTable: (field: string) => string | null,
  pathway: string | null,
): DecisionRow[] {
  const chosen = (row.intakeRecommendations as Record<string, string> | null) ?? {};
  const rowFor = (subType: string, codeTable: string): DecisionRow => ({
    subType,
    codeTable,
    recommendation: chosen[subType] ?? null,
  });
  const mode = fields.decisionSubTypes;
  // Increment 173 (CJAMS ROA CPS: Sub Types "ROA-CPS"): one row named by the complaint type.
  if (mode === 'complaint' && fields.complaintType)
    return [rowFor(fields.complaintType, 'intake-complaint-type')];
  if (mode === 'pathway') {
    const p = pathway ?? row.recommendedPathway ?? row.pathway;
    return p ? [rowFor(p, 'case-pathway')] : [];
  }
  if (mode.startsWith('details:')) {
    // Increment 175: `details:<a>,<b>@<table>`: the first of the fields with an answer (kinship: the
    // I&R Sub Type, else the request type), named by the table when one is given.
    const [list = '', named] = mode.slice('details:'.length).split('@');
    const field = list.split(',').find((f) => {
      const a = details?.[f];
      return Array.isArray(a) ? a.length > 0 : a !== undefined && a !== null && a !== '';
    });
    const answer = field ? details?.[field] : undefined;
    const values = Array.isArray(answer) ? answer.map(String) : answer ? [String(answer)] : [];
    const table = named || detailsCodeTable(field ?? list.split(',')[0] ?? '');
    if (table) return values.map((v) => rowFor(v, table));
  }
  return [rowFor(row.purpose, 'intake-purpose')];
}

/** The Decision grid of a report, its details answers and form read for the request types. */
export async function reportDecisionRows(
  tx: Tx,
  defs: DefinitionReader,
  responses: FormResponses,
  row: ReportRow,
  pathway: string | null,
): Promise<DecisionRow[]> {
  const fields = await purposeFields(tx, defs, row.purpose);
  const config = await reportWorkflowFor(tx, defs, row.purpose);
  const answers = row.detailsResponseId ? (await responses.get(tx, row.detailsResponseId)).answers : null;
  const form = config.detailsForm ? (await defs.form(tx, config.detailsForm)).definition : null;
  const tableOf = (field: string) =>
    form?.sections.flatMap((s) => s.fields).find((f) => f.key === field)?.codeTable ?? null;
  return decisionRows(row, fields, answers, tableOf, pathway);
}

/**
 * What the worker chooses on the Decision tab: a status and a recommendation per grid row, from the
 * purpose's lists (increment 173). A fixed status or recommendation (ROA "Request to close ROA CPS",
 * "Progress ROA"; I&R "Recommended to Close I&R") is the list's first value, whatever was sent.
 */
export async function decisionChoices(
  tx: Tx,
  codes: CodeTableReader,
  rows: readonly DecisionRow[],
  input: { workerStatus?: string | undefined; intakeRecommendations?: Record<string, string> | undefined },
  fields?: PurposeFields,
): Promise<Partial<ReportRow>> {
  const statusTable = fields?.workerStatusTable ?? 'intake-worker-status';
  const recommendationTable = fields?.recommendationTable ?? 'intake-recommendation';
  if (fields?.workerStatusFixed) {
    const fixed = (await codes.keys(tx, statusTable))[0];
    if (fixed) input = { ...input, workerStatus: fixed };
  }
  if (fields?.recommendationFixed) {
    const fixed = (await codes.keys(tx, recommendationTable))[0];
    if (fixed)
      input = { ...input, intakeRecommendations: Object.fromEntries(rows.map((r) => [r.subType, fixed])) };
  }
  const recommendations = input.intakeRecommendations ?? {};
  await assertCodes(tx, codes, [
    { field: 'workerStatus', table: statusTable, value: input.workerStatus },
    {
      field: 'intakeRecommendations',
      table: recommendationTable,
      value: Object.values(recommendations),
    },
  ]);
  const unknown = Object.keys(recommendations).filter((k) => !rows.some((r) => r.subType === k));
  if (unknown.length) {
    const message = 'Give a recommendation only for the sub-types listed on the Decision tab.';
    throw new ValidationError(message, [{ field: 'intakeRecommendations', code: 'INVALID', message }]);
  }
  return {
    ...(input.workerStatus ? { workerStatus: input.workerStatus } : {}),
    ...(input.intakeRecommendations ? { intakeRecommendations: recommendations } : {}),
  };
}

/**
 * Video 1 f0070 (CJAMS Submission History: STATUS, INTAKE RECOMMENDATION): what the worker sent with
 * the report, kept on the approval request so the history grid shows it.
 */
export function submissionDetails(row: ReportRow): Record<string, string> {
  const recommendations = Object.values((row.intakeRecommendations ?? {}) as Record<string, string>);
  return {
    ...(row.workerStatus ? { status: row.workerStatus } : {}),
    ...(recommendations.length ? { recommendation: [...new Set(recommendations)].join(',') } : {}),
  };
}
