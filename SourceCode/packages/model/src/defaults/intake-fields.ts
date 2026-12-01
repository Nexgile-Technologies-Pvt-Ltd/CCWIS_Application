import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 148 (CJAMS intake Narrative and Decision tabs, video fidelity 2026-11-01): which intake
 * fields a purpose shows and requires. The video shows the CPS intake (training video 1) and the
 * request-for-services intake (video 3); other purposes keep the product's behaviour until the
 * agency says otherwise.
 *
 * - `anonymousReporter`: the "Anonymous Reporter" checkbox (CJAMS shows it once the purpose is CPS).
 * - `historyClearanceRequired`: the "History Clearance Information *" box under the narrative must
 *   be filled before submit (CJAMS CPS and RFS intakes).
 * - `decisionSubTypes`: what the Decision tab lists one row for (CJAMS SUB TYPES): `pathway` (the
 *   CPS response type, "IR"), `details:<field>` (each answer of a details-form field, e.g. the RFS
 *   types, "In Home Services"), `purpose` (one row for the purpose) or (increment 173) `complaint`
 *   (one row named by the complaint type, "ROA-CPS").
 *
 * Increment 173 (CJAMS regression suites, ROA CPS In State / OOS and Information & Referral sheets):
 * - `reporterBlock`: `reporter` (CJAMS "Reporter Details": First Name*, Last Name*, Role*) or
 *   `requester` (I&R "REQUESTER DETAILS": First Name, Last Name, Call back Phone Number, Ext,
 *   Zip code*, "Refuses to share Zipcode").
 * - `workerStatusTable` / `workerStatusFixed`: the code table of the worker's Decision "Status *"
 *   and whether it is set and greyed (ROA "Request to close ROA CPS", I&R "Recommended to Close I&R").
 * - `recommendationTable` / `recommendationFixed`: the INTAKE RECOMMENDATION list and whether it is
 *   set and greyed (ROA "Progress ROA").
 * - `complaintType`: the COMPLAINT TYPE cell (a key of `intake-complaint-type`; empty: blank).
 * - `supervisorDecisionTable`: labels of the supervisor's choices by action (screen-in, screen-out,
 *   return); empty: the product's own wording. ROA: "Recommended to close ROA CPS", "Return to Worker".
 *
 * ROA-CPS, I&R and kinship navigation require the History Clearance Information (ROAIS-002 r10,
 * TC_I&R_01 r6, Kinship image35).
 */
export const INTAKE_PURPOSE_FIELDS: DecisionTable = {
  key: 'intake.purpose-fields',
  // v2 (increment 173): ROA-CPS, I&R and kinship rows; the reporter block, the Decision tab lists.
  // v3 (increment 175): kinship SUB TYPES "I&R Formal", "I&R Informal", "Kinship Navigation Services".
  // v4 (increment 190, ROH-18; Risk of Harm document image10): `supervisorStatusTable`, the code
  // table of the supervisor's Decision "Status *" recorded with an approval (CPS: "Accepted");
  // empty: no supervisor Status.
  version: 4,
  hitPolicy: 'FIRST',
  inputs: ['purpose'],
  outputs: [
    'anonymousReporter',
    'historyClearanceRequired',
    'decisionSubTypes',
    'reporterBlock',
    'workerStatusTable',
    'workerStatusFixed',
    'recommendationTable',
    'recommendationFixed',
    'complaintType',
    'supervisorDecisionTable',
    'supervisorStatusTable',
  ],
  rules: [
    {
      id: 'cps',
      when: [{ eq: 'cps' }],
      then: {
        ...base(),
        anonymousReporter: true,
        historyClearanceRequired: true,
        decisionSubTypes: 'pathway',
        supervisorStatusTable: 'intake-supervisor-status',
      },
    },
    {
      id: 'request-for-services',
      when: [{ eq: 'request-for-services' }],
      then: { ...base(), historyClearanceRequired: true, decisionSubTypes: 'details:rfsTypes' },
    },
    {
      id: 'roa-cps',
      when: [{ eq: 'roa-cps' }],
      then: {
        ...base(),
        historyClearanceRequired: true,
        decisionSubTypes: 'complaint',
        workerStatusTable: 'roa-worker-status',
        workerStatusFixed: true,
        recommendationTable: 'roa-recommendation',
        recommendationFixed: true,
        complaintType: 'roa-cps',
        supervisorDecisionTable: 'roa-supervisor-decision',
      },
    },
    {
      id: 'information-referral',
      when: [{ eq: 'information-referral' }],
      then: {
        ...base(),
        historyClearanceRequired: true,
        reporterBlock: 'requester',
        workerStatusTable: 'ir-worker-status',
        workerStatusFixed: true,
      },
    },
    {
      id: 'kinship-navigation',
      when: [{ eq: 'kinship-navigation' }],
      then: {
        ...base(),
        historyClearanceRequired: true,
        decisionSubTypes: 'details:irSubType,requestType@kin-decision-subtype',
      },
    },
    { id: 'other-purposes', when: [{ any: true }], then: base() },
  ],
};

function base(): Record<string, string | boolean> {
  return {
    anonymousReporter: false,
    historyClearanceRequired: false,
    decisionSubTypes: 'purpose',
    reporterBlock: 'reporter',
    workerStatusTable: 'intake-worker-status',
    workerStatusFixed: false,
    recommendationTable: 'intake-recommendation',
    recommendationFixed: false,
    complaintType: '',
    supervisorDecisionTable: '',
    supervisorStatusTable: '',
  };
}

export const INTAKE_FIELDS_RULES = [INTAKE_PURPOSE_FIELDS] as const;

export const INTAKE_FIELDS_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    // CJAMS Decision grid "INTAKE RECOMMENDATION" (the video shows "Screen In"; the submission
    // history reads "Screened In"). An agency adds its other values here.
    key: 'intake-recommendation',
    label: 'Intake recommendation',
    values: [
      { key: 'screen-in', label: 'Screen In' },
      { key: 'screen-out', label: 'Screen Out' },
    ],
  },
  {
    // CJAMS Decision tab "Status *" for the intake worker (the video shows "Review" only).
    key: 'intake-worker-status',
    label: 'Intake status (worker)',
    values: [{ key: 'review', label: 'Review' }],
  },
  {
    // Increment 190 (ROH-18; Risk of Harm document image10): the supervisor's Decision "Status *"
    // when approving (the image shows "Accepted"; other values not shown, open question Q190-2).
    key: 'intake-supervisor-status',
    label: 'Intake status (supervisor)',
    values: [{ key: 'accepted', label: 'Accepted' }],
  },
  // Increment 173 (CJAMS ROA CPS suites, ROAIS-004 r19 and ROAIS-005 r27).
  {
    key: 'intake-complaint-type',
    label: 'Intake complaint type',
    values: [{ key: 'roa-cps', label: 'ROA-CPS' }],
  },
  {
    key: 'roa-worker-status',
    label: 'ROA CPS status (worker)',
    values: [{ key: 'request-close-roa', label: 'Request to close ROA CPS' }],
  },
  {
    key: 'roa-recommendation',
    label: 'ROA CPS intake recommendation',
    values: [{ key: 'progress-roa', label: 'Progress ROA' }],
  },
  {
    key: 'roa-supervisor-decision',
    label: 'ROA CPS supervisor status',
    values: [
      { key: 'screen-in', label: 'Recommended to close ROA CPS' },
      { key: 'return', label: 'Return to Worker' },
    ],
  },
  // Increment 173 (CJAMS Information & Referral suite TC_I&R_01 r14): set and greyed.
  {
    key: 'ir-worker-status',
    label: 'Information and referral status (worker)',
    values: [{ key: 'recommended-close-ir', label: 'Recommended to Close I&R' }],
  },
];
