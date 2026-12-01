import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 271 (ADR-014; decision Q-SUB "video model only", which supersedes Q21-2): the
 * guardianship assistance and adoption assistance subsidy model of the two training videos. An
 * agreement is typed by program and agreement type, pays a monthly amount through rate periods of at
 * most 365 days, is reviewed every year, and can be suspended, extended to 21 or switched to the other
 * guardian or adoptive parent. Every step is approved or denied by the case supervisor.
 *
 * Statuses (all five workflows): incomplete (saved, not sent), review (waiting for the supervisor),
 * approved, denied (can be corrected and sent again); the agreement also has ended. A system
 * suspension (re-entry into care) is written approved at once by the finance module, as the video
 * shows ("system generated", already Approved); it has no workflow transition of its own.
 */

const CASE_USE = 'casework.case.use';
const CASE_APPROVE = 'casework.case.approve';

/** The three states every subsidy record shares, and the supervisor's approve / deny. */
const reviewStates = [
  { key: 'incomplete', label: 'Incomplete' },
  { key: 'review', label: 'Waiting for the supervisor' },
  { key: 'approved', label: 'Approved' },
  { key: 'denied', label: 'Denied' },
] as const;

const decide = [
  {
    action: 'approve',
    from: ['review'],
    to: 'approved',
    approval: { approverRoles: [CASE_APPROVE] },
  },
  // The approval inbox's "return" decision maps to deny (the video's Approved / Denied).
  { action: 'deny', from: ['review'], to: 'denied', roles: [CASE_APPROVE] },
] as const;

/**
 * The agreement (GAP1-33…1-41, ADP3-23…3-32). Submit guards, implemented by increment 274/282:
 * `required-fields` (agreement type, end date, the program's required fields), `signer-dates`
 * (signer one and the director) and `signatures` (signer one and the director: "Please add
 * Signature"). Approval of a guardianship agreement opens the IV-E guardianship determination (Q8).
 */
export const SUBSIDY_AGREEMENT: WorkflowDefinition = {
  key: 'finance.subsidy-agreement',
  version: 1,
  initial: 'incomplete',
  states: [...reviewStates, { key: 'ended', label: 'Ended', terminal: true }],
  transitions: [
    {
      action: 'submit',
      from: ['incomplete', 'denied'],
      to: 'review',
      roles: [CASE_USE],
      guards: ['required-fields', 'signer-dates', 'signatures'],
    },
    ...decide,
    { action: 'end', from: ['approved'], to: 'ended', roles: [CASE_APPROVE] },
  ],
};

/**
 * A rate period (GAP3-10…3-16, ADP3-35…3-42). Submit guards (increment 275): `period-valid`
 * (`validateRatePeriod`: at most `rate-max-days`, inside the agreement, no overlap, one pending at a
 * time) and `rate-cap` (`finance.subsidy-rate-cap`). Ending an approved period early sends it back to
 * review (`end-early`) while the approved end keeps paying. Approval date = decision date (D6).
 */
export const SUBSIDY_RATE: WorkflowDefinition = {
  key: 'finance.subsidy-rate',
  version: 1,
  initial: 'incomplete',
  states: reviewStates,
  transitions: [
    {
      action: 'submit',
      from: ['incomplete', 'denied'],
      to: 'review',
      roles: [CASE_USE],
      guards: ['period-valid', 'rate-cap'],
    },
    { action: 'end-early', from: ['approved'], to: 'review', roles: [CASE_USE], guards: ['end-early-valid'] },
    ...decide,
    // Increment 275: the supervisor denies an early end; the period stays approved with the end in
    // force (`approved_end_on`). The inbox's "return" maps here when the period was approved before.
    { action: 'deny-end-early', from: ['review'], to: 'approved', roles: [CASE_APPROVE] },
  ],
};

/** The annual review (GAP4-37…4-41; adoption Q7). Submit guard (277): `answers-complete`. */
export const SUBSIDY_REVIEW: WorkflowDefinition = {
  key: 'finance.subsidy-review',
  version: 1,
  initial: 'incomplete',
  states: reviewStates,
  transitions: [
    {
      action: 'submit',
      from: ['incomplete', 'denied'],
      to: 'review',
      roles: [CASE_USE],
      guards: ['answers-complete'],
    },
    ...decide,
  ],
};

/**
 * A suspension of payments (GAP4-7…4-9, 4-33…4-36). A worker's suspension, or a change of start or
 * end of an approved one (`submit` from approved), waits for the supervisor; until approved, the
 * dates in force stay as approved (Q11). Submit guard (278): `dates-valid` (end on or after the
 * start, and on or after the placement exit when the child has left care). An approved suspension
 * that has an end date is not changed again. Increment 278: `deny-change` (review → approved): the
 * supervisor denies a change of an approved suspension, which stays approved with its approved dates;
 * the inbox's "return" maps here when the suspension was approved before.
 */
export const SUBSIDY_SUSPENSION: WorkflowDefinition = {
  key: 'finance.subsidy-suspension',
  version: 1,
  initial: 'incomplete',
  states: reviewStates,
  transitions: [
    {
      action: 'submit',
      from: ['incomplete', 'denied', 'approved'],
      to: 'review',
      roles: [CASE_USE],
      guards: ['dates-valid', 'not-ended'],
    },
    ...decide,
    { action: 'deny-change', from: ['review'], to: 'approved', roles: [CASE_APPROVE] },
  ],
};

/**
 * A change to an agreement in effect (increment 279): switch payee (both persons need their own
 * provider record; approval ends the open rate period) or an extension past the end age (before the
 * maximum age). Submit guard: `change-valid`.
 */
export const SUBSIDY_CHANGE: WorkflowDefinition = {
  key: 'finance.subsidy-change',
  version: 1,
  initial: 'incomplete',
  states: reviewStates,
  transitions: [
    {
      action: 'submit',
      from: ['incomplete', 'denied'],
      to: 'review',
      roles: [CASE_USE],
      guards: ['change-valid'],
    },
    ...decide,
  ],
};

/**
 * The subsidy parameters (one value per setting). Daily rate = monthly × months-per-year ÷
 * days-per-year, rounded half up to whole cents, and used only for a partial month (Q9: a whole month
 * pays the monthly amount, `daily-rate-partial-months-only` = 1).
 */
export const SUBSIDY_PARAMETERS: DecisionTable = {
  key: 'finance.subsidy-parameters',
  // v2 (increment 284): notice-days, the Workspace notices' default window.
  version: 2,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    // GAP1-47, ADP3-23: the agreement ends on the child's 18th birthday.
    { id: 'end-age', when: [{ eq: 'end-age' }], then: { value: 18 } },
    // GAP1-43 (narration "28" is a transcription error, D21): an extension ends before the 21st birthday.
    { id: 'max-extended-age', when: [{ eq: 'max-extended-age' }], then: { value: 21 } },
    // Client document: a rate period lasts at most 365 days.
    { id: 'rate-max-days', when: [{ eq: 'rate-max-days' }], then: { value: 365 } },
    // GAP3-11, ADP3-36: the default end is the begin date + 1 year − 1 day (within rate-max-days).
    { id: 'rate-default-years', when: [{ eq: 'rate-default-years' }], then: { value: 1 } },
    // Q9: daily rate = monthly × 12 / 365.
    { id: 'months-per-year', when: [{ eq: 'daily-rate-months-per-year' }], then: { value: 12 } },
    { id: 'days-per-year', when: [{ eq: 'daily-rate-days-per-year' }], then: { value: 365 } },
    { id: 'partial-only', when: [{ eq: 'daily-rate-partial-months-only' }], then: { value: 1 } },
    // GAP4-7, GAP4-42: a re-entry into care suspends payments from the removal date + 30 days.
    { id: 'auto-suspend', when: [{ eq: 'auto-suspend-after-days' }], then: { value: 30 } },
    // GAP3-11, GAP4-38: the annual review, every 12 months.
    { id: 'review-months', when: [{ eq: 'annual-review-months' }], then: { value: 12 } },
    // GAP2-2, GAP4-23 ("Next 30 Days"): the Workspace's adoption and guardianship notices look this many
    // days ahead (agreement and rate-period ends, annual reviews due).
    { id: 'notice-days', when: [{ eq: 'notice-days' }], then: { value: 30 } },
  ],
};

/**
 * Q10: the cap on a rate period's monthly amount is the monthly board rate of the child's last foster
 * care placement (`finance.board-rate`). Above it, a guardianship amount is refused; an adoption
 * amount needs state-office approval and its date (ADP3-36). `{cap}` is the cap in dollars.
 */
export const SUBSIDY_RATE_CAP: DecisionTable = {
  key: 'finance.subsidy-rate-cap',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['program'],
  outputs: ['capSource', 'aboveCap', 'message'],
  rules: [
    {
      id: 'guardianship',
      when: [{ eq: 'guardianship' }],
      then: {
        capSource: 'last-placement-board-rate',
        aboveCap: 'refuse',
        message: 'The monthly amount cannot exceed the foster care rate of {cap}.',
      },
    },
    {
      id: 'adoption',
      when: [{ eq: 'adoption' }],
      then: {
        capSource: 'last-placement-board-rate',
        aboveCap: 'state-office-approval',
        message:
          'The monthly amount is above the foster care rate of {cap}: enter the state office approval and its date.',
      },
    },
  ],
};

/**
 * Each agreement type's program, whether it is a Title IV-E agreement (funding with an approved,
 * eligible IV-E determination, Q8) and whether it pays a monthly amount.
 */
export const SUBSIDY_AGREEMENT_TYPES: DecisionTable = {
  key: 'finance.subsidy-agreement-type',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['agreementType'],
  outputs: ['program', 'titleIvE', 'paysMonthly'],
  rules: [
    {
      id: 'gap-ive',
      when: [{ eq: 'title-iv-e-guardianship' }],
      then: { program: 'guardianship', titleIvE: true, paysMonthly: true },
    },
    {
      id: 'gap-state',
      when: [{ eq: 'state-guardianship' }],
      then: { program: 'guardianship', titleIvE: false, paysMonthly: true },
    },
    {
      id: 'adp-ive-medicaid',
      when: [{ eq: 'title-iv-e-adoption-medicaid-only' }],
      then: { program: 'adoption', titleIvE: true, paysMonthly: false },
    },
    {
      id: 'adp-ive-non-recurring',
      when: [{ eq: 'title-iv-e-adoption-non-recurring-only' }],
      then: { program: 'adoption', titleIvE: true, paysMonthly: false },
    },
    {
      id: 'adp-state',
      when: [{ eq: 'state-adoption' }],
      then: { program: 'adoption', titleIvE: false, paysMonthly: true },
    },
    {
      id: 'adp-ive',
      when: [{ eq: 'title-iv-e-adoption' }],
      then: { program: 'adoption', titleIvE: true, paysMonthly: true },
    },
  ],
};

export const SUBSIDY_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'subsidy-program',
    label: 'Subsidy program',
    values: [
      { key: 'guardianship', label: 'Guardianship assistance' },
      { key: 'adoption', label: 'Adoption assistance' },
    ],
  },
  {
    // GAP1-47 (two values) and ADP3-24 (four values, in the video's order).
    key: 'subsidy-agreement-type',
    label: 'Assistance agreement type',
    values: [
      { key: 'title-iv-e-guardianship', label: 'Title IV-E Guardianship Assistance Agreement' },
      { key: 'state-guardianship', label: 'State/Tribal Guardianship Assistance Agreement' },
      { key: 'title-iv-e-adoption-medicaid-only', label: 'Adoption Title IV-E Agreement Medicaid Only' },
      {
        key: 'title-iv-e-adoption-non-recurring-only',
        label: 'Adoption Title IV-E Agreement non-recurring expense only',
      },
      { key: 'state-adoption', label: 'State/Tribal Adoption Assistance Agreement' },
      { key: 'title-iv-e-adoption', label: 'Title IV-E Adoption assistance agreement' },
    ],
  },
  {
    // GAP4-7: the system value; the others are agency PLACEHOLDERS (the video never opens the list).
    key: 'subsidy-suspension-reason',
    label: 'Suspension reason',
    values: [
      {
        key: 'child-entered-out-of-home-care',
        label: 'Child entered out-of-home placement (system generated)',
      },
      { key: 'child-left-caregiver-home', label: 'The child no longer lives with the caregiver' },
      { key: 'caregiver-request', label: 'The caregiver asked to suspend payments' },
      { key: 'other', label: 'Other' },
    ],
  },
  {
    // GAP3-11: "Rate Type" is shown but never opened. PLACEHOLDERS.
    key: 'subsidy-rate-type',
    label: 'Rate type',
    values: [
      { key: 'negotiated', label: 'Negotiated rate' },
      { key: 'standard', label: 'Standard rate' },
    ],
  },
  {
    // ADP3-36: "Primary Basis for Special Needs?" is never opened. PLACEHOLDERS after the federal
    // special-needs factors (Social Security Act §473(c)).
    key: 'subsidy-special-needs-basis',
    label: 'Primary basis for special needs',
    values: [
      { key: 'age', label: 'Age' },
      { key: 'sibling-group', label: 'Member of a sibling group' },
      { key: 'ethnic-background', label: 'Racial or ethnic background' },
      { key: 'medical-condition', label: 'Medical condition' },
      { key: 'disability', label: 'Physical, mental or emotional disability' },
      { key: 'other', label: 'Other' },
    ],
  },
  {
    // ADP3-28, ADP3-30: "Within State" is seen; the others are PLACEHOLDERS.
    key: 'subsidy-placed-from',
    label: 'Child placed from',
    values: [
      { key: 'within-state', label: 'Within State' },
      { key: 'other-state', label: 'Another state' },
      { key: 'other-country', label: 'Another country' },
    ],
  },
  {
    // ADP3-30: "Title IV-E Agency" is seen; the others are PLACEHOLDERS.
    key: 'subsidy-placed-by',
    label: 'Child placed by',
    values: [
      { key: 'title-iv-e-agency', label: 'Title IV-E Agency' },
      { key: 'private-agency', label: 'Private agency under agreement' },
      { key: 'tribal-agency', label: 'Tribal agency' },
      { key: 'independent', label: 'Independent person' },
    ],
  },
  {
    key: 'subsidy-change-kind',
    label: 'Agreement change',
    values: [
      { key: 'switch-payee', label: 'Switch guardian or adoptive parent' },
      { key: 'extension', label: 'Extension past 18 (to 21 at the latest)' },
    ],
  },
  {
    // Increment 279: why the primary guardian or adoptive parent is switched (client documents).
    key: 'subsidy-switch-reason',
    label: 'Why the guardian or adoptive parent is switched',
    values: [
      { key: 'death', label: 'Death of the primary guardian or adoptive parent' },
      { key: 'divorce-separation', label: 'Divorce or separation' },
      { key: 'incapacity', label: 'Illness or incapacity' },
      { key: 'household-change', label: 'The child lives with the other guardian or adoptive parent' },
      { key: 'other', label: 'Other' },
    ],
  },
  {
    key: 'subsidy-end-reason',
    label: 'Why the agreement ended',
    values: [
      { key: 'age', label: 'The child reached the age limit' },
      { key: 'caregiver-request', label: 'The caregiver asked to end it' },
      { key: 'no-longer-responsible', label: 'The caregiver is no longer responsible for the child' },
      { key: 'death', label: 'Death of the child' },
      { key: 'other', label: 'Other' },
    ],
  },
];

export const SUBSIDY_WORKFLOWS = [
  SUBSIDY_AGREEMENT,
  SUBSIDY_RATE,
  SUBSIDY_REVIEW,
  SUBSIDY_SUSPENSION,
  SUBSIDY_CHANGE,
] as const;
export const SUBSIDY_RULES = [SUBSIDY_PARAMETERS, SUBSIDY_RATE_CAP, SUBSIDY_AGREEMENT_TYPES] as const;
