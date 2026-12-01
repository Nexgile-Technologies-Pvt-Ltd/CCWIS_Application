import { ValidationError } from '@ccwis/contracts';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { addHours, type DefinitionReader } from '../../workflow/workflow.api.js';
import { allegationsOf, participantsOf, type ReportRow } from './report.store.js';

/** What the `intake.report-workflow` decision table configures for an intake purpose (PR5). */
export interface ReportWorkflowConfig {
  readonly workflowKey: string;
  readonly label: string;
  /** Screen-in opens a case (CPS) or only closes the report as provided (information and referral). */
  readonly opensCase: boolean;
  /** Details form the purpose records (empty when none). */
  readonly detailsForm: string;
  /** Decision table that screens this purpose (empty: no screening). */
  readonly screeningTable: string;
  /** Which module screen-in opens a case in: investigation or service (empty: none). */
  readonly caseKind: string;
  /** casework.case-config row the service case opens with (in-home, sen, …). */
  readonly caseType: string;
  /** Details-form field whose answer becomes the case's sub-program area (empty: the case type's). */
  readonly subProgramField: string;
  /** Increment 85: the SDM screening tool the purpose completes (empty: none). */
  readonly screeningForm: string;
  /** Increment 173: the name of the details form's tab (CJAMS "ROA CPS"; empty: the product's). */
  readonly detailsLabel: string;
}

export async function reportWorkflowFor(
  tx: Tx,
  defs: DefinitionReader,
  purpose: string,
): Promise<ReportWorkflowConfig> {
  const out = (await defs.decide(tx, 'intake.report-workflow', { purpose })).outputs[0];
  if (!out) throw new ValidationError(`No report workflow is configured for the ${purpose} purpose.`);
  return {
    workflowKey: String(out['workflowKey']),
    label: String(out['label'] ?? purpose),
    opensCase: out['opensCase'] !== false,
    detailsForm: String(out['detailsForm'] ?? ''),
    // Tables from before this output existed screened every purpose with the CPS table.
    screeningTable: String(out['screeningTable'] ?? 'cps-ir.screening-response'),
    caseKind: String(out['caseKind'] ?? (out['opensCase'] === false ? '' : 'investigation')),
    caseType: String(out['caseType'] ?? 'in-home'),
    subProgramField: String(out['subProgramField'] ?? ''),
    screeningForm: String(out['screeningForm'] ?? ''),
    detailsLabel: String(out['detailsLabel'] ?? ''),
  };
}

/** Increment 148: what `intake.purpose-fields` configures for a purpose (CJAMS Narrative and Decision tabs). */
export interface PurposeFields {
  readonly anonymousReporter: boolean;
  readonly historyClearanceRequired: boolean;
  /** `pathway`, `details:<field>`, `purpose` or `complaint`: what the Decision grid lists one row for. */
  readonly decisionSubTypes: string;
  /** Increment 173: `reporter` (CJAMS Reporter Details) or `requester` (I&R Requester Details). */
  readonly reporterBlock: 'reporter' | 'requester';
  /** Increment 173: the worker's Decision Status list, and whether it is set and greyed. */
  readonly workerStatusTable: string;
  readonly workerStatusFixed: boolean;
  /** Increment 173: the INTAKE RECOMMENDATION list, and whether it is set and greyed. */
  readonly recommendationTable: string;
  readonly recommendationFixed: boolean;
  /** Increment 173: the COMPLAINT TYPE (an intake-complaint-type key; empty: blank). */
  readonly complaintType: string;
  /** Increment 173: labels of the supervisor's choices by action (empty: the product's). */
  readonly supervisorDecisionTable: string;
  /** Increment 190 (ROH-18): the supervisor's Decision Status list on approval (empty: none). */
  readonly supervisorStatusTable: string;
}

export async function purposeFields(tx: Tx, defs: DefinitionReader, purpose: string): Promise<PurposeFields> {
  const out = (await defs.decide(tx, 'intake.purpose-fields', { purpose })).outputs[0] ?? {};
  const text = (key: string, fallback: string) => String(out[key] || fallback);
  return {
    // Before the table existed every purpose offered an anonymous reporter and nothing more.
    anonymousReporter: out['anonymousReporter'] !== false,
    historyClearanceRequired: out['historyClearanceRequired'] === true,
    decisionSubTypes: text('decisionSubTypes', 'purpose'),
    reporterBlock: out['reporterBlock'] === 'requester' ? 'requester' : 'reporter',
    workerStatusTable: text('workerStatusTable', 'intake-worker-status'),
    workerStatusFixed: out['workerStatusFixed'] === true,
    recommendationTable: text('recommendationTable', 'intake-recommendation'),
    recommendationFixed: out['recommendationFixed'] === true,
    complaintType: text('complaintType', ''),
    supervisorDecisionTable: text('supervisorDecisionTable', ''),
    supervisorStatusTable: text('supervisorStatusTable', ''),
  };
}

export interface SubmitCheck {
  readonly key: string;
  readonly label: string;
  readonly met: boolean;
  readonly detail: string;
}

/**
 * The submit checklist, evaluated live: the same answers are the workflow's submit guards, and only
 * the checks the report's workflow names are returned (CPS needs people and allegations; I&R needs
 * the narrative and the request details).
 */
export async function submitChecks(
  tx: Tx,
  defs: DefinitionReader,
  row: ReportRow,
  delayReason?: string,
  /** Increment 183 (ROA-20): shown details fields the agency has not configured (unsetDetailSettings). */
  unsetSettings: readonly string[] = [],
): Promise<SubmitCheck[]> {
  const definition = await defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
  const guards = new Set(definition.transitions.find((t) => t.action === 'submit')?.guards);
  const participants = await participantsOf(tx, row.id);
  const allegations = await allegationsOf(tx, row.id);
  const victims = participants.filter((p) => p.roles.includes('alleged-victim')).length;
  const maltreators = participants.filter((p) => p.roles.includes('alleged-maltreator')).length;
  const hours = Number(
    (await defs.decide(tx, 'cps-ir.timer-durations', { timer: 'intake-submission' })).outputs[0]?.['hours'] ??
      0,
  );
  const late = tx.now > addHours(row.receivedAt, hours);
  // Increment 85: SDM before submit, when the purpose has the tool and the agency requires it.
  const sdmNeeded =
    guards.has('sdm-completed') &&
    Boolean((await reportWorkflowFor(tx, defs, row.purpose)).screeningForm) &&
    (await defs.decide(tx, 'intake.sdm-settings', { setting: 'required' })).outputs[0]?.['value'] !== false;
  // Increment 148 (CJAMS "History Clearance Information *"): where the purpose requires it.
  const historyNeeded =
    guards.has('history-clearance-recorded') &&
    (await purposeFields(tx, defs, row.purpose)).historyClearanceRequired;
  const all: SubmitCheck[] = [
    {
      key: 'has-person',
      label: 'At least one family member recorded',
      met: participants.length > 0,
      detail: `${participants.length} recorded`,
    },
    {
      key: 'has-victim-and-maltreator',
      label: 'At least one alleged victim and one alleged maltreator',
      met: victims > 0 && maltreators > 0,
      detail: `${victims} alleged victim(s), ${maltreators} alleged maltreator(s)`,
    },
    {
      key: 'has-allegation',
      label: 'At least one allegation',
      met: allegations.length > 0,
      detail: `${allegations.length} recorded`,
    },
    {
      key: 'sdm-completed',
      label: 'Screening tool completed',
      met: !sdmNeeded || Boolean(row.sdmResponseId),
      detail: !sdmNeeded ? 'Not required' : row.sdmResponseId ? 'Completed' : 'Missing',
    },
    {
      key: 'narrative-recorded',
      label: 'What the caller described',
      met: Boolean(row.narrative?.trim()),
      detail: row.narrative?.trim() ? 'Recorded' : 'Missing',
    },
    // Increment 119 (CJAMS intake Narrative tab): incident location and date are required for CPS, and
    // a known reporter needs a name and a role.
    {
      key: 'incident-recorded',
      label: 'Incident location and date of the alleged incident',
      met: Boolean(row.incidentLocation?.trim() && row.incidentDate),
      detail:
        [row.incidentLocation?.trim() ? null : 'location missing', row.incidentDate ? null : 'date missing']
          .filter(Boolean)
          .join(', ') || 'Recorded',
    },
    {
      key: 'reporter-recorded',
      label: 'Reporter name and role (unless anonymous or unknown)',
      // CPS-035: the "Anonymous reporter" Role needs no name either.
      met:
        row.anonymous ||
        row.reporterUnknown ||
        row.reporterRole === 'anonymous' ||
        Boolean(row.reporterName?.trim() && row.reporterRole),
      detail:
        row.anonymous || row.reporterRole === 'anonymous'
          ? 'Anonymous'
          : row.reporterUnknown
            ? 'Unknown reporter'
            : row.reporterName?.trim() && row.reporterRole
              ? 'Recorded'
              : 'Name or role missing',
    },
    // Increment 173 (CJAMS I&R REQUESTER DETAILS): the zip code, unless the requester refuses to share it.
    requesterCheck(row),
    {
      key: 'history-clearance-recorded',
      label: 'History Clearance Information',
      met: !historyNeeded || Boolean(row.historyClearanceInfo),
      detail: !historyNeeded ? 'Not required' : row.historyClearanceInfo ? 'Recorded' : 'Missing',
    },
    {
      key: 'details-recorded',
      label: 'Request details recorded',
      met: Boolean(row.detailsResponseId) && !unsetSettings.length,
      detail: unsetSettings.length ? unsetSettings.join(' ') : row.detailsResponseId ? 'Recorded' : 'Missing',
    },
    {
      key: 'delay-reason-when-late',
      label: 'Reason for late submission',
      met: !late || Boolean(delayReason?.trim() || row.submittedDelayReason),
      detail: late ? `Required: more than ${Math.round(hours / 24)} days after receipt` : 'Not needed',
    },
  ];
  return all.filter((c) => guards.has(c.key));
}

function requesterCheck(row: ReportRow): SubmitCheck {
  const d = (row.reporterDetails ?? {}) as Record<string, unknown>;
  const zip = typeof d['postalCode'] === 'string' && d['postalCode'].trim() !== '';
  const refused = d['zipRefused'] === 'yes';
  return {
    key: 'requester-recorded',
    label: "Requester's zip code (unless the requester refuses to share it)",
    met: zip || refused,
    detail: zip ? 'Recorded' : refused ? 'Refuses to share the zip code' : 'Zip code missing',
  };
}

/**
 * Increment 119 (CJAMS: ROA-CPS in state is closed at intake, out of state opens a non-CPS service
 * case): the purpose's routing, overridden by `intake.case-routing` for the requesting jurisdiction
 * recorded in the details form (`sourceType`).
 */
export async function routedWorkflowFor(
  tx: Tx,
  defs: DefinitionReader,
  purpose: string,
  details: Readonly<Record<string, unknown>> | null,
): Promise<ReportWorkflowConfig> {
  const base = await reportWorkflowFor(tx, defs, purpose);
  const source = details?.['sourceType'];
  const route = (
    await defs.decide(tx, 'intake.case-routing', {
      purpose,
      source: typeof source === 'string' ? source : '',
    })
  ).outputs[0];
  if (route?.['caseKind'] === 'none') return { ...base, opensCase: false, caseKind: '' };
  if (route?.['caseKind'] === 'service')
    return {
      ...base,
      // Increment 173: ROA-CPS closes at intake by default; the routing row opens the case.
      opensCase: true,
      caseKind: 'service',
      caseType: String(route['caseType'] || base.caseType || 'in-home'),
    };
  return base;
}
