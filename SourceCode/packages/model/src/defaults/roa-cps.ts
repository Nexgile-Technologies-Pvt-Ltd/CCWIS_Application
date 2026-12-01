import type { FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';
import { SCREENING_RESPONSE } from './cps-ir.rules.js';

/**
 * Request of Assistance, CPS (workflows 5 and 6, model2.json flows `roa-cps-in-state` and
 * `roa-cps-out-of-state`) as product defaults.
 *
 * Increment 173 (CJAMS regression suites Stage 1 and Stage 3, sheets "ROA CPS - In State"
 * ROAIS-001..007 and "ROA CPS - OOS" ROAOOS-001..010, identical in both): the worker records the
 * Narrative (reporter, narrative, History Clearance Information), the persons, the relationships and
 * the ROA CPS tab, then the Decision tab: Status "Request to close ROA CPS", complaint type and sub
 * type "ROA-CPS", recommendation "Progress ROA", all read-only. No SDM, allegations or incident
 * details (the suites walk no such tab; the model's "SDM" stage disagrees, the suites win). The
 * supervisor chooses "Recommended to close ROA CPS" (approve) or "Return to Worker"; there is no
 * screen out. In state closes at intake; out of state opens a service case (intake.case-routing).
 */
export const ROA_CPS_REPORT: WorkflowDefinition = {
  key: 'roa-cps.report',
  // v3 (increment 119): followed cps-ir.report v4. v4 (increment 173): its own CJAMS workflow.
  version: 4,
  initial: 'draft',
  states: [
    { key: 'draft', label: 'Draft' },
    { key: 'pending-approval', label: 'Waiting for the supervisor' },
    { key: 'returned', label: 'Returned to intake worker' },
    { key: 'screened-in', label: 'Recommended to close ROA CPS', terminal: true },
  ],
  transitions: [
    {
      action: 'submit',
      from: ['draft', 'returned'],
      to: 'pending-approval',
      roles: ['intake.report.use'],
      guards: [
        'narrative-recorded',
        'reporter-recorded',
        'history-clearance-recorded',
        'details-recorded',
        'delay-reason-when-late',
      ],
    },
    {
      action: 'screen-in',
      from: ['pending-approval'],
      to: 'screened-in',
      approval: { approverRoles: ['intake.report.decide'] },
    },
    { action: 'return', from: ['pending-approval'], to: 'returned', roles: ['intake.report.decide'] },
  ],
};

/**
 * Screening for ROA-CPS: the CPS table without the rules that force IR for a fatality or a victim
 * under 1 (pass03 I12, S5). Increment 173: no purpose names it any more (ROA-CPS is not screened);
 * kept so reports and change packages that name it still resolve.
 */
export const ROA_SCREENING_RESPONSE: DecisionTable = {
  ...SCREENING_RESPONSE,
  key: 'roa-cps.screening-response',
  // v2 (increment 85): the CPS table's SDM inputs and recommendation.
  // v3 (increment 86): the CPS table's pathwayIr input.
  version: 3,
  rules: SCREENING_RESPONSE.rules.filter((r) => !['fatality', 'infant', 'sdm-infant'].includes(r.id)),
};

/**
 * The ROA CPS tab, "ROA CPS Details" (ROAIS-003 r17-18, ROAOOS-003 r17): Type of Service requested,
 * Suggested Type of Resources (optional), In State / Out of State, Jurisdiction of Investigation
 * (optional in state; disabled out of state, so not shown), CPS ID (mandatory in state, optional out
 * of state; typed, pasted or found with the search), ROA State (the agency's own state, read-only, in
 * state; a state list out of state). The two lists are the Kinship lists (intake-lists.ts).
 */
export const ROA_DETAILS: FormDefinition = {
  key: 'roa-cps.details',
  // v2 (increment 173): the CJAMS fields; "Requesting agency", "Assistance requested" and the
  // tribal and court requester types are retired (answers saved on v1 keep their form version).
  version: 2,
  sections: [
    {
      key: 'roa',
      label: 'ROA CPS details',
      fields: [
        {
          key: 'serviceType',
          label: 'Type of service requested',
          type: 'select',
          required: true,
          codeTable: 'service-type-requested',
        },
        {
          key: 'suggestedResource',
          label: 'Suggested type of resources',
          type: 'select',
          codeTable: 'suggested-resource-type',
        },
        {
          key: 'sourceType',
          label: 'In State / Out of State',
          type: 'radio',
          required: true,
          codeTable: 'roa-source-type',
        },
        {
          key: 'jurisdiction',
          label: 'Jurisdiction of investigation',
          type: 'text',
          maxLength: 120,
          visibleWhen: { field: 'sourceType', equals: 'in-state' },
        },
        {
          key: 'cpsId',
          label: 'CPS ID',
          type: 'text',
          maxLength: 40,
          // Required only where shown: in state (a hidden field is never required).
          required: true,
          visibleWhen: { field: 'sourceType', equals: 'in-state' },
        },
        {
          key: 'cpsIdOther',
          label: 'CPS ID',
          type: 'text',
          maxLength: 40,
          visibleWhen: { field: 'sourceType', equals: 'out-of-state' },
        },
        {
          key: 'roaStateHome',
          label: 'ROA state',
          type: 'text',
          readOnly: true,
          prefill: 'roa.homeState',
          visibleWhen: { field: 'sourceType', equals: 'in-state' },
        },
        {
          key: 'roaState',
          label: 'ROA state',
          type: 'select',
          codeTable: 'us-state',
          visibleWhen: { field: 'sourceType', equals: 'out-of-state' },
        },
      ],
    },
  ],
};

export const ROA_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'roa-source-type',
    label: 'ROA CPS: in state or out of state',
    // Increment 173 (both ROA suites): the two CJAMS values. "A tribal agency" and "A court" are
    // retired (an agency that takes ROA from a tribe or a court adds them back; open question).
    values: [
      { key: 'in-state', label: 'In State' },
      { key: 'out-of-state', label: 'Out of State' },
    ],
  },
];

/**
 * Increment 173: ROA CPS settings. `home-state` is the agency's own state (a `us-state` key, e.g.
 * "MN"): the read-only ROA State of an in-state request (CJAMS defaults it to its own state).
 * Product default: empty, the agency sets it. Increment 183 (ROA-20): while empty the agency's AFCARS
 * state code (reporting.afcars-agency `agency-code`) gives it; with neither, the field reads "Not set"
 * and an in-state request cannot be submitted.
 */
export const ROA_SETTINGS: DecisionTable = {
  key: 'intake.roa-settings',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [{ id: 'home-state', when: [{ eq: 'home-state' }], then: { value: '' } }],
};

/**
 * Where an approved intake goes, by purpose and the requesting jurisdiction (increment 119; CJAMS
 * application overview: ROA-CPS in state ends "Closed at Intake"; out of state opens a non-CPS
 * service case). caseKind 'none' closes at intake; '' keeps the purpose's own routing
 * (intake.report-workflow, which closes ROA-CPS at intake from increment 173).
 */
export const CASE_ROUTING: DecisionTable = {
  key: 'intake.case-routing',
  // v2 (increment 190, ROA-39): out of state opens the roa-oos case type (its own closure checklist).
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['purpose', 'source'],
  outputs: ['caseKind', 'caseType'],
  rules: [
    {
      id: 'roa-in-state',
      when: [{ eq: 'roa-cps' }, { eq: 'in-state' }],
      then: { caseKind: 'none', caseType: '' },
    },
    {
      id: 'roa-out-of-state',
      when: [{ eq: 'roa-cps' }, { eq: 'out-of-state' }],
      then: { caseKind: 'service', caseType: 'roa-oos' },
    },
    { id: 'default', when: [{ any: true }, { any: true }], then: { caseKind: '', caseType: '' } },
  ],
};

export const ROA_CPS_WORKFLOWS = [ROA_CPS_REPORT] as const;
export const ROA_CPS_RULES = [ROA_SCREENING_RESPONSE, CASE_ROUTING, ROA_SETTINGS] as const;
export const ROA_CPS_FORMS = [ROA_DETAILS] as const;
