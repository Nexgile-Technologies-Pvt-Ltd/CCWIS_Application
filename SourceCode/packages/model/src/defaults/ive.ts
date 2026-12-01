import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';
import { IVE_FIDELITY_CODE_TABLES, IVE_FIDELITY_RULES } from './ive-outcome.js';
import { IVE_WORKSHEET_FORMS } from './ive-worksheet.js';
import { IVE_MONTHLY_CLAIMING } from './ive-claiming.js';

/**
 * Title IV-E foster care initial determination (model2.json `ive-foster-care-eligibility`, FD 11;
 * increment 13). An approved removal with an approved placement (increment 188) opens the
 * determination for the IV-E supervisor, who assigns a
 * specialist; the specialist completes the AFDC-relatedness worksheet, runs the determination and
 * sends it with a narrative; the IV-E supervisor approves. The reference ran its rules in an
 * external engine and auto-approved with an uncalled batch (D-94); here the rules are decision
 * tables and only a supervisor decision approves.
 *
 * The AFDC need standard and asset limit are STATE-SPECIFIC: the values below are synthetic
 * placeholders until the agency loads its 1996 AFDC state plan values.
 */
export const IVE_DETERMINATION: WorkflowDefinition = {
  key: 'ive.foster-care-determination',
  version: 2,
  initial: 'to-be-assigned',
  states: [
    { key: 'to-be-assigned', label: 'To be assigned' },
    { key: 'in-progress', label: 'In progress' },
    { key: 'submitted', label: 'Waiting for the IV-E supervisor' },
    { key: 'returned', label: 'Returned for changes' },
    { key: 'approved', label: 'Approved', terminal: true },
    // Increment 15: open redeterminations close when the child exits care (episode end, FD 11).
    { key: 'ended', label: 'Closed: episode ended', terminal: true },
  ],
  transitions: [
    {
      action: 'assign',
      from: ['to-be-assigned', 'in-progress', 'returned'],
      to: 'in-progress',
      roles: ['eligibility.ive.assign'],
    },
    {
      action: 'submit',
      from: ['in-progress', 'returned'],
      to: 'submitted',
      roles: ['eligibility.ive.use'],
      guards: ['determined', 'narrative-recorded'],
    },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: ['eligibility.ive.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['eligibility.ive.approve'] },
  ],
};

/**
 * Synthetic placeholder AFDC need standard by assistance-unit size. STATE-SPECIFIC: the agency loads
 * its July 16, 1996 State plan values. `monthlyNeed` is dollars (the manual worksheet income);
 * increment 160 adds `monthlyNeedCents`, the same amount in integer cents, for the deemed income
 * calculation.
 */
export const AFDC_NEED_STANDARD: DecisionTable = {
  key: 'ive.afdc-need-standard',
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['householdSize'],
  outputs: ['monthlyNeed', 'monthlyNeedCents'],
  rules: [
    { id: 'size-1', when: [{ eq: 1 }], then: { monthlyNeed: 250, monthlyNeedCents: 25_000 } },
    { id: 'size-2', when: [{ eq: 2 }], then: { monthlyNeed: 437, monthlyNeedCents: 43_700 } },
    { id: 'size-3', when: [{ eq: 3 }], then: { monthlyNeed: 532, monthlyNeedCents: 53_200 } },
    { id: 'size-4', when: [{ eq: 4 }], then: { monthlyNeed: 621, monthlyNeedCents: 62_100 } },
    { id: 'size-5', when: [{ eq: 5 }], then: { monthlyNeed: 697, monthlyNeedCents: 69_700 } },
    { id: 'size-6-plus', when: [{ gte: 6 }], then: { monthlyNeed: 773, monthlyNeedCents: 77_300 } },
  ],
};

/**
 * Determination parameters: asset limit (dollars; federal ceiling $10,000), age limit at removal,
 * days after removal for the reasonable-efforts finding (60, 45 CFR 1356.21(b)(1)) and for the
 * best-interest finding after a voluntary placement agreement (180, 45 CFR 1356.22). Increment 170
 * (v2): the specified-relative look-back and the redetermination due days.
 */
export const IVE_PARAMETERS: DecisionTable = {
  key: 'ive.parameters',
  version: 2,
  hitPolicy: 'UNIQUE',
  inputs: ['parameter'],
  outputs: ['value'],
  rules: [
    { id: 'asset-limit', when: [{ eq: 'asset-limit' }], then: { value: 10000 } },
    { id: 'age-limit', when: [{ eq: 'age-limit' }], then: { value: 18 } },
    { id: 'reasonable-efforts-days', when: [{ eq: 'reasonable-efforts-days' }], then: { value: 60 } },
    { id: 'vpa-days', when: [{ eq: 'vpa-days' }], then: { value: 180 } },
    // Increment 170: lived with a specified relative within six months (42 U.S.C. 672(a)(3)(A)(ii)(II));
    // a redetermination is due 30 days after the review period END (FD 11).
    { id: 'relative-months', when: [{ eq: 'relative-months' }], then: { value: 6 } },
    { id: 'redetermination-due-days', when: [{ eq: 'redetermination-due-days' }], then: { value: 30 } },
  ],
};

/**
 * Agency choices for Title IV-E determinations (increment 78; product owner answers of 2026-10-15):
 * - `approve-incomplete` (Q13-3): `yes` lets an "incomplete" determination go to and be approved by
 *   the IV-E supervisor; `no` requires a complete determination first.
 * - `voluntary-from` (Q13-2): for a voluntary placement, whether the 180-day best-interest window runs
 *   from the `removal` or from the `agreement` signing date the specialist records (missing until then).
 * - `extension-age` (Q15-2): the age to which IV-E foster care is extended; 18 means not extended,
 *   21 the federal maximum (42 U.S.C. 675(8)(B)). `extension-conditions`: the conditions of
 *   675(8)(B)(iv) the agency accepts, comma-separated keys of code table `ive-extension-condition`.
 * Increment 170 (v2):
 * - `signatures` `required` (FD 11 img17, img15): the specialist signs and dates when sending, the
 *   IV-E supervisor when approving (drawn on the pad, as the CPS assessment review); `optional`.
 * - `episode-end` `manual` (FD 11 episode end): when the child exits care the period holding the
 *   exit ends on the exit date and stays with the specialist, who records the end and determines it;
 *   later periods are withdrawn. `automatic` closes open redeterminations (before increment 170).
 * - `safe-haven-afdc` `met`: for a safe haven baby (parents unknown) the removal home, deprivation,
 *   income and asset criteria are met (S3-MX r15 Eligible Reimbursable); `evaluate` checks them.
 * Increment 188 (v3):
 * - `episode-start` `removal-and-placement` (FD 11 "Once the child is removed and placed in the foster
 *   home, the Foster care episode is generated"; S3-FC r2 "removal … approved and placement is
 *   approved"; IVE-FC-1): the determination opens when the removal and a placement of it are both
 *   approved, whichever comes last; `removal` opens it on the removal approval (before increment 188).
 * Increment 191 (v4):
 * - `age-limit-period` `split` (S3-MX r28–r31 "18 birthday" determination; IVE-FC-79): the review
 *   period holding the day the child reaches `ive.parameters` age-limit ends the day before, and a
 *   period starts on the birthday, so the age and 18–21 criteria apply from the birthday; the yearly
 *   court finding is still looked for across the annual period. `annual` keeps annual periods (the
 *   age is read at each period's start, before increment 191). Product default: the sources show an
 *   "18 birthday" determination but not how its period is cut (open question).
 */
export const IVE_SETTINGS: DecisionTable = {
  key: 'ive.settings',
  version: 4,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'approve-incomplete', when: [{ eq: 'approve-incomplete' }], then: { value: 'yes' } },
    { id: 'voluntary-from', when: [{ eq: 'voluntary-from' }], then: { value: 'removal' } },
    { id: 'extension-age', when: [{ eq: 'extension-age' }], then: { value: 18 } },
    {
      id: 'extension-conditions',
      when: [{ eq: 'extension-conditions' }],
      then: { value: 'secondary-education,post-secondary,employment,employment-barriers,medical-condition' },
    },
    { id: 'signatures', when: [{ eq: 'signatures' }], then: { value: 'required' } },
    { id: 'episode-end', when: [{ eq: 'episode-end' }], then: { value: 'manual' } },
    { id: 'safe-haven-afdc', when: [{ eq: 'safe-haven-afdc' }], then: { value: 'met' } },
    { id: 'episode-start', when: [{ eq: 'episode-start' }], then: { value: 'removal-and-placement' } },
    { id: 'age-limit-period', when: [{ eq: 'age-limit-period' }], then: { value: 'split' } },
  ],
};

export const IVE_CODE_TABLES: readonly CodeTableDefault[] = [
  ...IVE_FIDELITY_CODE_TABLES,
  {
    key: 'ive-outcome',
    label: 'Title IV-E determination',
    values: [
      { key: 'eligible-reimbursable', label: 'Eligible, reimbursable' },
      { key: 'eligible-non-reimbursable', label: 'Eligible, not reimbursable' },
      { key: 'ineligible', label: 'Not eligible' },
      { key: 'incomplete', label: 'Incomplete: information missing' },
    ],
  },
  {
    key: 'ive-citizenship',
    label: 'Citizenship or immigration status',
    values: [
      { key: 'citizen', label: 'US citizen' },
      { key: 'qualified-alien', label: 'Qualified alien' },
      { key: 'not-qualified', label: 'Not a qualified alien' },
    ],
  },
  {
    key: 'specified-relative',
    label: 'Specified relative',
    values: [
      { key: 'parent', label: 'Parent' },
      { key: 'grandparent', label: 'Grandparent' },
      { key: 'sibling', label: 'Sibling' },
      { key: 'aunt-uncle', label: 'Aunt or uncle' },
      { key: 'other-relative', label: 'Other relative by blood, marriage or adoption' },
    ],
  },
  {
    key: 'ive-extension-condition',
    label: 'Extended foster care condition (42 U.S.C. 675(8)(B)(iv))',
    values: [
      { key: 'secondary-education', label: 'Completing secondary education or an equivalent credential' },
      { key: 'post-secondary', label: 'Enrolled in post-secondary or vocational education' },
      { key: 'employment', label: 'Employed at least 80 hours a month' },
      { key: 'employment-barriers', label: 'In a program to promote or remove barriers to employment' },
      { key: 'medical-condition', label: 'Unable to do these because of a medical condition' },
      // Increment 191 (S3-MX r31, r36): no condition met → Eligible, not reimbursable.
      { key: 'none', label: 'None of these conditions' },
    ],
  },
  {
    key: 'deprivation-factor',
    label: 'Deprivation factor',
    values: [
      { key: 'absence', label: 'Continued absence of a parent' },
      { key: 'incapacity', label: 'Physical or mental incapacity of a parent' },
      { key: 'unemployment', label: 'Unemployment of the principal earner' },
      { key: 'under-employment', label: 'Under-employment of the principal earner' },
      { key: 'death', label: 'Death of a parent' },
      { key: 'none', label: 'No deprivation' },
    ],
  },
];

export const IVE_WORKFLOWS = [IVE_DETERMINATION] as const;
export const IVE_RULES = [
  AFDC_NEED_STANDARD,
  IVE_PARAMETERS,
  IVE_SETTINGS,
  ...IVE_FIDELITY_RULES,
  IVE_MONTHLY_CLAIMING,
] as const;
export const IVE_FORMS = [...IVE_WORKSHEET_FORMS] as const;
