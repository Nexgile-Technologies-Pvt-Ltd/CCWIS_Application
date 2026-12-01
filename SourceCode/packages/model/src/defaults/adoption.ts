import type { FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';
import { ADOPTION_REQUIREMENTS_V3, ADOPTION_TPR_RECOMMENDATION } from './adoption-280.js';
import {
  ADOPTION_281_CODE_TABLES,
  ADOPTION_DISCLOSURE_V3,
  ADOPTION_PLANNING_COMPLETE,
  ADOPTION_PLANNING_NOTICES,
  ADOPTION_PLANNING_V3,
} from './adoption-281.js';
import { ADOPTION_STOP_ORDER_V3 } from './adoption-282.js';

/**
 * Adoption up to finalisation (model2.json `rfs-adoption` stages 1–15, FD 07; increment 21). Each
 * step's prerequisites are workflow guards the API evaluates live; the numbers (supervision period,
 * post-placement visits) are the `casework.adoption-requirements` table.
 */
export const ADOPTION: WorkflowDefinition = {
  key: 'casework.adoption',
  version: 2,
  initial: 'planning',
  states: [
    { key: 'planning', label: 'Finding an adoptive family' },
    { key: 'matched', label: 'Adoptive family selected' },
    { key: 'placed', label: 'In the pre-adoptive home' },
    { key: 'finalised', label: 'Adoption finalised', terminal: true },
    { key: 'withdrawn', label: 'Adoption plan withdrawn', terminal: true },
  ],
  transitions: [
    {
      action: 'match',
      from: ['planning'],
      to: 'matched',
      roles: ['casework.case.use'],
      guards: ['diligent-search', 'matching-review', 'home-study', 'family-selected'],
    },
    {
      action: 'place',
      from: ['matched'],
      to: 'placed',
      roles: ['casework.case.use'],
      // Increment 53 (FR8.94): an interstate adoptive placement needs the ICPC approval first.
      guards: ['pre-adoptive-placement', 'icpc-approved'],
    },
    {
      action: 'finalise',
      from: ['placed'],
      to: 'finalised',
      roles: ['casework.case.use'],
      guards: [
        'legally-free',
        'disclosure-approved',
        'supervision-period',
        'post-placement-visits',
        'decree-recorded',
      ],
    },
    {
      action: 'withdraw',
      from: ['planning', 'matched', 'placed'],
      to: 'withdrawn',
      roles: ['casework.case.use'],
    },
  ],
};

/** The full disclosure to the adoptive family, approved by the supervisor (FD 07 §12). */
export const ADOPTION_DISCLOSURE_FLOW: WorkflowDefinition = {
  key: 'casework.adoption-disclosure',
  version: 1,
  initial: 'none',
  states: [
    { key: 'none', label: 'Not sent' },
    { key: 'submitted', label: 'Waiting for the supervisor' },
    { key: 'returned', label: 'Returned for changes' },
    { key: 'approved', label: 'Approved', terminal: true },
  ],
  transitions: [
    {
      action: 'submit',
      from: ['none', 'returned'],
      to: 'submitted',
      roles: ['casework.case.use'],
      guards: ['disclosure-recorded'],
    },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: ['casework.case.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['casework.case.approve'] },
  ],
};

export const ADOPTION_DISCLOSURE: FormDefinition = {
  key: 'casework.adoption-disclosure',
  version: 1,
  sections: [
    {
      key: 'disclosed',
      label: 'What was disclosed to the adoptive family',
      fields: [
        { key: 'health', label: 'Health and medical history', type: 'checkbox' },
        { key: 'genetic', label: 'Genetic and family health history', type: 'checkbox' },
        { key: 'education', label: 'Education and developmental history', type: 'checkbox' },
        { key: 'placements', label: 'Placement history', type: 'checkbox' },
        { key: 'trauma', label: 'History of abuse, neglect and trauma', type: 'checkbox' },
        { key: 'tribal', label: 'Tribal membership and ICWA status', type: 'checkbox' },
        { key: 'assistance', label: 'Adoption assistance available', type: 'checkbox' },
        { key: 'disclosedOn', label: 'Date of the disclosure meeting', type: 'date', required: true },
        { key: 'disclosedTo', label: 'Who received the disclosure', type: 'text', required: true },
        { key: 'note', label: 'Notes', type: 'textarea' },
      ],
    },
  ],
};

export const ADOPTION_REQUIREMENTS: DecisionTable = {
  key: 'casework.adoption-requirements',
  // v2 (increment 24, Q21-4): finalisation-ends-removal (1 = send the exit from care for approval).
  version: 2,
  hitPolicy: 'UNIQUE',
  inputs: ['requirement'],
  outputs: ['value'],
  rules: [
    // At least six months in the pre-adoptive home before finalisation (FD 07 §3; state law varies).
    { id: 'supervision', when: [{ eq: 'supervision-days' }], then: { value: 180 } },
    // At least three post-placement visits in that period (FD 07 §3).
    { id: 'visits', when: [{ eq: 'post-placement-visits' }], then: { value: 3 } },
    { id: 'ends-removal', when: [{ eq: 'finalisation-ends-removal' }], then: { value: 0 } },
  ],
};

export const ADOPTION_CODE_TABLES: readonly CodeTableDefault[] = [
  // AFCARS 1355.44(h)(1), (h)(2), (h)(13) (increment 38); federal wording in reporting.afcars-mapping.
  {
    key: 'adoptive-marital-status',
    label: 'Marital status of the adoptive parents',
    values: [
      { key: 'married-couple', label: 'Married couple' },
      { key: 'married-individual', label: 'Married, but adopting individually' },
      { key: 'separated', label: 'Separated' },
      { key: 'unmarried-couple', label: 'Unmarried couple' },
      { key: 'single', label: 'Single adult' },
    ],
  },
  {
    key: 'adoptive-relationship',
    label: "The child's relationship to the adoptive parents",
    values: [
      { key: 'relative', label: 'Relative' },
      { key: 'kin', label: 'Kin (not related)' },
      { key: 'non-relative', label: 'Non-relative' },
      { key: 'foster-parent', label: 'Foster parent' },
    ],
  },
  {
    key: 'adoption-jurisdiction',
    label: 'Where the adoptive family lives',
    values: [
      { key: 'intra', label: 'In the state or tribal service area' },
      { key: 'inter', label: 'Another state or tribal service area' },
      { key: 'intercountry', label: 'Outside the United States' },
    ],
  },
  {
    key: 'adoption-recruitment',
    label: 'Recruitment',
    values: [
      { key: 'relative-search', label: 'Diligent relative search' },
      { key: 'state-exchange', label: 'State adoption exchange' },
      { key: 'national-exchange', label: 'National adoption exchange' },
      { key: 'child-specific', label: 'Child-specific recruitment' },
      { key: 'current-caregiver', label: 'Current foster family' },
      { key: 'other', label: 'Other' },
    ],
  },
  ...ADOPTION_281_CODE_TABLES,
];

/**
 * Break the link (FD 07 §17–18; decisions Q21-1 and Q29-1..4; increment 29): after finalisation and
 * exit from care, the supervisor approves; the child gets a new person record under the adoptive
 * name, the foster care identity and (when no other child remains) the case are sealed, and a
 * confidential adoption case opens. Increment 283 (decision Q2): the case, the new identity and the
 * sealing follow the approval when the worker creates the adoption case.
 */
export const BREAK_THE_LINK: WorkflowDefinition = {
  key: 'casework.break-the-link',
  // v2 (increment 189, ADP-29; FD 07 ¶160-166): the CJAMS Break the Link checks: legally free (TPR
  // of both parents), the approved pre-adoptive placement and the adoptive placement agreement signed.
  // v3 (increment 283, ADP4-23, decision Q2): the request carries no adoptive name; the worker names
  // the child when creating the adoption case after the approval. "Approved" no longer opens the case.
  version: 3,
  initial: 'none',
  states: [
    { key: 'none', label: 'Not started' },
    { key: 'submitted', label: 'Waiting for the supervisor' },
    { key: 'returned', label: 'Returned for changes' },
    { key: 'approved', label: 'Approved', terminal: true },
  ],
  transitions: [
    {
      action: 'submit',
      from: ['none', 'returned'],
      to: 'submitted',
      roles: ['casework.case.use'],
      guards: [
        'finalised',
        'removal-ended',
        'court-order-recorded',
        'legally-free',
        'pre-adoptive-placement',
        'agreement-signed',
      ],
    },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: ['casework.case.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['casework.case.approve'] },
  ],
};

export const ADOPTION_WORKFLOWS = [ADOPTION, ADOPTION_DISCLOSURE_FLOW, BREAK_THE_LINK] as const;
// Increment 178: the CJAMS disclosure checklist (v2) and the adoption planning steps.
// Increment 280: the planning form v2 (no TPR section), the TPR recommendation form, the stop order
// and the requirements v3 (the product's extra adoption steps as agency settings, Q12).
// Increment 281: the planning form v3 (emotional ties grid), the disclosure checklist v3 (the video's
// wording, the documents list), the sub-step completeness and notices tables and the stop order v2.
export const ADOPTION_FORMS = [
  ADOPTION_DISCLOSURE_V3,
  ADOPTION_PLANNING_V3,
  ADOPTION_TPR_RECOMMENDATION,
] as const;
export const ADOPTION_RULES = [
  ADOPTION_REQUIREMENTS_V3,
  // Increment 282: stop order v3 (break the link waits for the adoption subsidy stop).
  ADOPTION_STOP_ORDER_V3,
  ADOPTION_PLANNING_COMPLETE,
  ADOPTION_PLANNING_NOTICES,
] as const;
