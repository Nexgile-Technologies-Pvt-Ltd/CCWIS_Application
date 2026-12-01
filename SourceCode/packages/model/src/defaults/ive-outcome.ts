import type { Condition, DecisionRule, DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Title IV-E foster care outcome and timing rules in the CJAMS structure (increment 170; FD 11 and
 * the Stage 3 "Title IV-E Test case Matrics", S3-MX rows cited per rule). Each criterion the
 * evaluator works out is `pass | fail | missing` (some have more values, named below); these tables
 * say what a criterion's value does to the outcome, so an agency changes the effect by configuration.
 */

/** Initial determination criteria, in table input order. */
export const IVE_INITIAL_CRITERIA = [
  'removal-type',
  'agency-responsible',
  'court-ctw',
  'court-re',
  'relative-removed-from',
  'relative-lived-with',
  'age',
  'citizenship',
  'income',
  'assets',
  'deprivation',
  'placement',
  'ssi',
] as const;

/** Redetermination criteria; `lapse` is none | temporary | permanent | missing, `extended` may be n/a. */
export const IVE_REDETERMINATION_CRITERIA = [
  'initial',
  'agency-responsible',
  'lapse',
  'court-vpa',
  'court-finding',
  'age',
  'extended',
  'placement',
  'ssi',
] as const;

const anyOf = (n: number) => Array.from({ length: n }, (): Condition => ({ any: true }));
function rule(
  inputs: readonly string[],
  id: string,
  criterion: string,
  value: string,
  outcome: string,
  citation: string,
): DecisionRule {
  const when = anyOf(inputs.length);
  when[inputs.indexOf(criterion)] = { eq: value };
  return { id, when, then: { outcome, citation } };
}

const INITIAL_INELIGIBLE: Record<string, string> = {
  'removal-type': '42 U.S.C. 672(a)(2)(A)',
  'agency-responsible': '42 U.S.C. 672(a)(2)(B); 45 CFR 1356.71',
  'court-ctw': '42 U.S.C. 672(a)(2)(A)(ii); 45 CFR 1356.21(c)',
  'court-re': '42 U.S.C. 672(a)(2)(A)(ii); 45 CFR 1356.21(b)(1)',
  'relative-removed-from': '42 U.S.C. 672(a)(1), (a)(3)(A)(ii)',
  'relative-lived-with': '42 U.S.C. 672(a)(3)(A)(ii)(II)',
  age: '42 U.S.C. 672(a)(1); 675(8)',
  citizenship: '8 U.S.C. 1611, 1641',
  income: '42 U.S.C. 672(a)(3)(A)',
  assets: '42 U.S.C. 672(a)(3)(A)',
  deprivation: '42 U.S.C. 672(a)(3)(A)',
};
const NON_REIMBURSABLE: Record<string, string> = {
  placement: '42 U.S.C. 672(b), (c); 45 CFR 1356.71',
  ssi: 'Child Welfare Policy Manual 8.4F (SSI and IV-E concurrent receipt)',
};

/**
 * Initial determination (S3-MX r2–r15, r43–r51): missing information makes it incomplete; a failed
 * removal, court, relative, demographic, income, asset or deprivation criterion makes the child
 * ineligible (InEligible); a placement that is not reimbursable or SSI the agency does not suspend
 * makes the child eligible but not reimbursable (r3, r4); otherwise eligible and reimbursable.
 */
export const IVE_OUTCOME_V2: DecisionTable = {
  key: 'ive.foster-care-outcome',
  version: 2,
  hitPolicy: 'FIRST',
  inputs: [...IVE_INITIAL_CRITERIA],
  outputs: ['outcome', 'citation'],
  rules: [
    ...IVE_INITIAL_CRITERIA.map((c) =>
      rule(
        IVE_INITIAL_CRITERIA,
        `${c}-missing`,
        c,
        'missing',
        'incomplete',
        'FD 11: Incomplete (missing information)',
      ),
    ),
    ...Object.entries(INITIAL_INELIGIBLE).map(([c, cite]) =>
      rule(IVE_INITIAL_CRITERIA, `${c}-fails`, c, 'fail', 'ineligible', cite),
    ),
    ...Object.entries(NON_REIMBURSABLE).map(([c, cite]) =>
      rule(IVE_INITIAL_CRITERIA, `${c}-fails`, c, 'fail', 'eligible-non-reimbursable', cite),
    ),
    {
      id: 'all-met',
      when: anyOf(IVE_INITIAL_CRITERIA.length),
      then: { outcome: 'eligible-reimbursable', citation: '42 U.S.C. 672(a), (b)' },
    },
  ],
};

const R = IVE_REDETERMINATION_CRITERIA;
/**
 * Redetermination (S3-MX r17–r41, r53–r146): an ineligible initial, the end of the agency's
 * responsibility (r26, FD 11 episode end) or a permanent lapse make the period ineligible even with
 * information missing; a voluntary placement without its 180-day judicial finding is ineligible
 * (r54, r84, r124; 42 U.S.C. 672(e)); past the extended foster care age is ineligible; a missing
 * later finding (REFPP or best interest; r25, r61, r91; 45 CFR 1356.21(b)(2)), a placement that is
 * not reimbursable, SSI not suspended and a failed 18–21 condition (r31, r36) make it eligible, not
 * reimbursable. A temporary lapse is not described by the sources: not reimbursable is the product
 * default (question in increment-170.md).
 */
export const IVE_REDETERMINATION_OUTCOME: DecisionTable = {
  key: 'ive.redetermination-outcome',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: [...R],
  outputs: ['outcome', 'citation'],
  rules: [
    rule(
      R,
      'initial-fails',
      'initial',
      'fail',
      'ineligible',
      'FD 11: the redetermination inherits an ineligible initial',
    ),
    rule(
      R,
      'agency-responsible-fails',
      'agency-responsible',
      'fail',
      'ineligible',
      '42 U.S.C. 672(a)(2)(B); FD 11 episode end',
    ),
    rule(
      R,
      'lapse-permanent',
      'lapse',
      'permanent',
      'ineligible',
      '42 U.S.C. 672(a)(2)(B); FD 11 episode end',
    ),
    ...R.map((c) =>
      rule(R, `${c}-missing`, c, 'missing', 'incomplete', 'FD 11: Incomplete (missing information)'),
    ),
    rule(R, 'court-vpa-fails', 'court-vpa', 'fail', 'ineligible', '42 U.S.C. 672(e); 45 CFR 1356.22'),
    rule(R, 'age-fails', 'age', 'fail', 'ineligible', '42 U.S.C. 675(8)(B)'),
    rule(
      R,
      'court-finding-fails',
      'court-finding',
      'fail',
      'eligible-non-reimbursable',
      '45 CFR 1356.21(b)(2)(ii)',
    ),
    rule(R, 'placement-fails', 'placement', 'fail', 'eligible-non-reimbursable', '42 U.S.C. 672(b), (c)'),
    rule(R, 'ssi-fails', 'ssi', 'fail', 'eligible-non-reimbursable', 'Child Welfare Policy Manual 8.4F'),
    rule(R, 'extended-fails', 'extended', 'fail', 'eligible-non-reimbursable', '42 U.S.C. 675(8)(B)(iv)'),
    rule(
      R,
      'lapse-temporary',
      'lapse',
      'temporary',
      'eligible-non-reimbursable',
      'Product default (no source)',
    ),
    {
      id: 'all-met',
      when: anyOf(R.length),
      then: { outcome: 'eligible-reimbursable', citation: '42 U.S.C. 672(a), (b); 45 CFR 1356.21(b)(2)' },
    },
  ],
};

/**
 * Review periods (FD 11 img38; increment 170): the first redetermination period starts on the
 * removal date and ends on the last day of the month before the removal anniversary month, later
 * periods run a year from the first of that month (e.g. 04/15/2020–03/31/2021, 04/01/2021–03/31/2022).
 * A voluntary placement's first period is the 180 days of the agreement (S3-MX "1st Redet (180 days)";
 * 42 U.S.C. 672(e)); `firstPeriodDays` 0 means the annual boundary.
 */
export const IVE_REVIEW_PERIODS: DecisionTable = {
  key: 'ive.review-periods',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['removalKind'],
  outputs: ['firstPeriodDays'],
  rules: [
    { id: 'court-ordered', when: [{ eq: 'court-ordered' }], then: { firstPeriodDays: 0 } },
    { id: 'safe-haven', when: [{ eq: 'safe-haven' }], then: { firstPeriodDays: 0 } },
    { id: 'voluntary', when: [{ eq: 'voluntary' }], then: { firstPeriodDays: 180 } },
  ],
};

/**
 * Voluntary placement agreement types (S3-MX r43–r146): the finding needed within 180 days of the
 * agreement (best interest, or contrary to welfare and reasonable efforts for a time-limited VPA, r84)
 * and the finding later redeterminations need (best interest r61, r142; reasonable efforts to finalise
 * the permanency plan r91). Maryland's types: the list is a configurable code table.
 */
export const IVE_VPA_TYPES: DecisionTable = {
  key: 'ive.vpa-type',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['vpaType'],
  outputs: ['finding180', 'laterFinding'],
  rules: [
    {
      id: 'child-with-disability',
      when: [{ eq: 'child-with-disability' }],
      then: { finding180: 'best-interest', laterFinding: 'best-interest' },
    },
    {
      id: 'time-limited',
      when: [{ eq: 'time-limited' }],
      then: { finding180: 'ctw-and-re', laterFinding: 'refpp' },
    },
    {
      id: 'enhanced-aftercare',
      when: [{ eq: 'enhanced-aftercare' }],
      then: { finding180: 'best-interest', laterFinding: 'best-interest' },
    },
  ],
};

/**
 * Filling the Income Summary from the case (increment 170; FD 11 "Name: the household members from
 * the service case"): a member's AFDC role and whether they start in the assistance unit, from their
 * relationship to the child; the specialist changes both on the screen.
 */
export const IVE_HOUSEHOLD_PREFILL: DecisionTable = {
  key: 'ive.household-prefill',
  // v2 (CPS-004): the explicit biological mother and father are parents too.
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['relationship'],
  outputs: ['role', 'inUnit'],
  rules: [
    {
      id: 'parent',
      when: [
        { in: ['parent', 'biological-parent', 'biological-mother', 'biological-father', 'adoptive-parent'] },
      ],
      then: { role: 'parent', inUnit: true },
    },
    {
      id: 'stepparent',
      when: [{ in: ['step-parent', 'parent-partner'] }],
      then: { role: 'stepparent', inUnit: false },
    },
    { id: 'sibling', when: [{ in: ['sibling', 'half-sibling'] }], then: { role: 'sibling', inUnit: true } },
    { id: 'grandparent', when: [{ eq: 'grandparent' }], then: { role: 'other', inUnit: false } },
    { id: 'other', when: [{ any: true }], then: { role: 'other', inUnit: false } },
  ],
};

/** Whether a person Finance income source is earned income (1996 AFDC earned income disregards). */
export const IVE_INCOME_EARNED: DecisionTable = {
  key: 'ive.income-earned',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['source'],
  outputs: ['earned'],
  rules: [
    { id: 'earned', when: [{ in: ['employment', 'self-employment'] }], then: { earned: true } },
    { id: 'unearned', when: [{ any: true }], then: { earned: false } },
  ],
};

const placeholder = (key: string, label: string) => ({ key, label: `SYN placeholder: ${label}` });

/** Increment 170 code tables. Values the sources do not list are SYN placeholders (questions). */
export const IVE_FIDELITY_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'yes-no-na',
    label: 'Yes, no or not applicable',
    values: [
      { key: 'yes', label: 'Yes' },
      { key: 'no', label: 'No' },
      { key: 'na', label: 'N/A' },
    ],
  },
  {
    key: 'ive-vpa-type',
    label: 'Type of voluntary placement agreement (IV-E)',
    values: [
      { key: 'child-with-disability', label: 'VPA: child with disability' },
      { key: 'time-limited', label: 'VPA: time limited' },
      { key: 'enhanced-aftercare', label: 'VPA: enhanced aftercare' },
    ],
  },
  {
    key: 'deprivation-absence-reason',
    label: 'Reason for absence (deprivation)',
    values: [
      { key: 'desertion', label: 'Desertion' },
      { key: 'incarceration', label: 'Incarceration' },
      { key: 'paternity-not-established', label: 'Paternity not established' },
      { key: 'other-absence', label: 'Other absences' },
      { key: 'none', label: 'None' },
    ],
  },
  {
    key: 'ive-financial-info',
    label: 'Financial information of all assistance unit members in the IV-E record',
    values: [
      { key: 'yes', label: 'Yes' },
      {
        key: 'no',
        label: 'No (Request information from the case worker and place documentation in IV-E case/record)',
      },
      { key: 'not-verified', label: 'Not Verified' },
    ],
  },
  {
    key: 'ive-lapse-type',
    label: 'Type of lapse in placement and care responsibility',
    values: [
      { key: 'permanent', label: 'Permanent' },
      { key: 'temporary', label: 'Temporary' },
    ],
  },
  {
    key: 'ive-lapse-kind',
    label: 'Kind of lapse in placement and care responsibility',
    values: [
      { key: 'custody-other-than-agency', label: 'Custody other than agency' },
      { key: 'hospital', label: 'Hospital' },
      { key: 'runaway', label: 'Runaway' },
      placeholder('syn-other-lapse', 'other kind of lapse'),
    ],
  },
  {
    key: 'ive-court-hearing-type',
    label: 'Type of court hearing (IV-E episode end)',
    values: [placeholder('syn-hearing-review', 'review hearing'), { key: 'other', label: 'Other' }],
  },
  {
    key: 'ive-ssi-type',
    label: 'Type of SSI or SSA benefit',
    values: [{ key: 'ssi', label: 'SSI' }, placeholder('syn-ssa', 'SSA benefit')],
  },
  {
    key: 'ive-alien-status',
    label: 'Qualified alien status',
    values: [
      placeholder('syn-lawful-permanent-resident', 'lawful permanent resident'),
      placeholder('syn-refugee', 'refugee or asylee'),
    ],
  },
  {
    key: 'ive-income-verification',
    label: 'Income or asset verification',
    values: [
      { key: 'cares-verified', label: 'Eligibility system verified' },
      { key: 'client-reported', label: 'Client reported' },
      { key: 'csea-verified', label: 'CSEA verified' },
      { key: 'pay-stub', label: 'Pay Stub' },
    ],
  },
  {
    key: 'ive-income-disregard',
    label: 'Income or asset disregard',
    values: [
      placeholder('syn-disregard-excluded-income', 'income excluded by the State plan'),
      placeholder('syn-disregard-excluded-asset', 'excluded resource'),
    ],
  },
  {
    key: 'ive-asset-type',
    label: 'Asset type',
    values: [
      { key: 'cash', label: 'Cash' },
      { key: 'investment-fund', label: 'Investment fund' },
      { key: 'life-insurance', label: 'Life insurance' },
      placeholder('syn-other-asset', 'other asset'),
    ],
  },
];

export const IVE_FIDELITY_RULES = [
  IVE_OUTCOME_V2,
  IVE_REDETERMINATION_OUTCOME,
  IVE_REVIEW_PERIODS,
  IVE_VPA_TYPES,
  IVE_HOUSEHOLD_PREFILL,
  IVE_INCOME_EARNED,
] as const;
