import { stateOfFips, ValidationError } from '@ccwis/contracts';
import { report } from '@ccwis/db';
import { type FieldDefinition, type FormDefinition, type FormResponse, isVisible } from '@ccwis/engine-forms';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import { Controller, Get, Injectable, Query } from '@nestjs/common';
import { and, asc, eq, ilike, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { unitsInScope } from '../../../common/access-scope.js';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission } from '../../authz/authz.api.js';
import type { CodeTableReader } from '../../config/config.api.js';
import type { FormResponses } from '../../forms/forms.api.js';
import { CurrentActor } from '../../platform/platform.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { purposeFields, reportWorkflowFor } from './report-config.js';
import type { ReportRow } from './report.store.js';

/**
 * Increment 173 (CJAMS ROA CPS suites ROAIS-003 r17-18, ROAIS-005 r27): the ROA CPS tab's
 * read-only ROA State, the CPS ID search, and the supervisor's choices in the purpose's words.
 */

/** A setting's text value ('' when the table or the row is missing). */
async function setting(tx: Tx, defs: DefinitionReader, table: string, key: string): Promise<string> {
  const out = (await defs.decide(tx, table, { setting: key }).catch(() => null))?.outputs[0];
  return typeof out?.['value'] === 'string' ? out['value'].trim() : '';
}

/**
 * The agency's own state (a us-state key): intake.roa-settings `home-state`; when that is empty,
 * increment 183 (ROA-20) takes the state of the agency's AFCARS state code (reporting.afcars-agency
 * `agency-code`, a 2-digit state FIPS code). '' when neither is configured.
 */
async function homeState(tx: Tx, defs: DefinitionReader): Promise<string> {
  const own = await setting(tx, defs, 'intake.roa-settings', 'home-state');
  if (own) return own;
  return stateOfFips(await setting(tx, defs, 'reporting.afcars-agency', 'agency-code')) ?? '';
}

/** Increment 183 (ROA-20): what a read-only prefilled value the agency has not configured needs. */
const UNSET: Readonly<Record<string, string>> = {
  'roa.homeState':
    "your agency's own state is not set. An administrator sets it (intake.roa-settings, home-state) before an in-state ROA CPS request can be submitted.",
};

/**
 * Values the details forms' read-only prefilled fields show (`roa.homeState`: the agency's own
 * state, by its us-state label). The server writes them, not the client. For display (the report
 * view), an unset value reads "Not set: …" instead of a blank locked field (increment 183, ROA-20).
 */
export async function detailsContext(
  tx: Tx,
  defs: DefinitionReader,
  codes: CodeTableReader,
  forDisplay = false,
): Promise<Record<string, string>> {
  const state = await homeState(tx, defs);
  const unset = forDisplay ? `Not set: ${UNSET['roa.homeState']}` : '';
  return { 'roa.homeState': state ? ((await codes.labelOf(tx, 'us-state', state)) ?? state) : unset };
}

/**
 * Increment 183 (ROA-20): the saved details' shown read-only fields whose value the agency has not
 * configured ("ROA state: your agency's own state is not set …"); submit is refused while any is.
 */
export async function unsetDetailSettings(
  tx: Tx,
  defs: DefinitionReader,
  codes: CodeTableReader,
  responses: FormResponses,
  row: ReportRow,
): Promise<string[]> {
  if (!row.detailsResponseId) return [];
  const config = await reportWorkflowFor(tx, defs, row.purpose);
  if (!config.detailsForm) return [];
  const { definition } = await defs.form(tx, config.detailsForm);
  const answers = (await responses.get(tx, row.detailsResponseId)).answers;
  const context = await detailsContext(tx, defs, codes);
  return definition.sections
    .flatMap((s) => s.fields)
    .filter((f) => f.readOnly && f.prefill && f.prefill in context && !context[f.prefill])
    .filter((f) => isVisible(f, answers))
    .map((f) => `${f.label}: ${UNSET[f.prefill!] ?? 'not configured for your agency.'}`);
}

/** Increment 183 (ROA-20): refuses the submit while a shown read-only field is not configured. */
export async function assertDetailSettings(...args: Parameters<typeof unsetDetailSettings>): Promise<void> {
  const unset = await unsetDetailSettings(...args);
  if (unset.length) throw new ValidationError(unset.join(' '));
}

/** The answers with every shown read-only prefilled field set from the context (never from the client). */
export function withContextValues(
  definition: FormDefinition,
  answers: FormResponse,
  context: Readonly<Record<string, string>>,
): FormResponse {
  const fixed = definition.sections
    .flatMap((s) => s.fields)
    .filter((f: FieldDefinition) => f.readOnly && f.prefill && f.prefill in context);
  if (!fixed.length) return answers;
  return { ...answers, ...Object.fromEntries(fixed.map((f) => [f.key, context[f.prefill!] || null])) };
}

/**
 * The supervisor's choices on this report: the workflow's decision actions, labelled from the
 * purpose's table (ROA "Recommended to close ROA CPS", "Return to Worker"); empty labels keep the
 * product's wording. ROA-CPS has no screen out.
 */
export async function decisionOptions(
  tx: Tx,
  defs: DefinitionReader,
  codes: CodeTableReader,
  row: ReportRow,
  definition: WorkflowDefinition,
): Promise<{ decisionActions: string[]; decisionLabels: Record<string, string> }> {
  const actions = ['screen-in', 'screen-out', 'return'].filter((a) =>
    definition.transitions.some((t) => t.action === a),
  );
  const table = (await purposeFields(tx, defs, row.purpose)).supervisorDecisionTable;
  const labels: Record<string, string> = {};
  if (table) for (const v of await codes.values(tx, table)) labels[v.key] = v.label;
  return { decisionActions: actions, decisionLabels: labels };
}

const SearchQuery = z.object({ q: z.string().trim().min(2).max(40) });

/**
 * The CPS ID search (CJAMS magnifying glass on the ROA CPS tab): CPS intakes of this agency whose
 * number starts with what was typed, newest first. Only the number, the date and whether a CPS case
 * was opened are returned; the worker may also type or paste an ID that is not found.
 */
@Injectable()
export class CpsIdSearch {
  constructor(private readonly uow: UnitOfWork) {}

  find(actor: ActorContext, q: string) {
    return this.uow.run(actor, async (tx) => {
      // Restricted reports are left out; other reports in the scope of the user's intake read.
      const units = unitsInScope(actor.access, 'intake.report.read');
      const inUnits =
        units === 'all' ? undefined : units.length ? inArray(report.orgUnitId, units) : sql`false`;
      const rows = await tx.db
        .select({
          reportNumber: report.reportNumber,
          receivedAt: report.receivedAt,
          investigationId: report.investigationId,
        })
        .from(report)
        .where(
          and(
            eq(report.purpose, 'cps'),
            eq(report.restricted, false),
            isNull(report.deletedAt),
            ilike(report.reportNumber, `${escape(q)}%`),
            inUnits,
          ),
        )
        .orderBy(asc(report.reportNumber))
        .limit(10);
      return rows.map((r) => ({
        cpsId: r.reportNumber,
        receivedAt: r.receivedAt.toISOString(),
        caseOpened: r.investigationId !== null,
      }));
    });
  }
}

const escape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

@Controller('intake/cps-ids')
export class CpsIdSearchController {
  constructor(private readonly search: CpsIdSearch) {}

  @Get()
  @RequirePermission('intake.report.use', 'use')
  find(@Query() query: unknown, @CurrentActor() actor: ActorContext) {
    return this.search.find(actor, parseBody(SearchQuery, query).q);
  }
}
