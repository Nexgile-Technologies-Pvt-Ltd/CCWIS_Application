import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Deemed income for Title IV-E AFDC relatedness (increment 160; model2.json `ive-fc-ws-afdc`
 * "Assistance unit (removal home)": income deemed, disregard applied, stepparent / grandparent
 * deeming; BR-IVE-008, BR-IVE-011). A child is AFDC-related when the removal home would have
 * qualified for AFDC under the State plan in effect on July 16, 1996 (42 U.S.C. 672(a)(3)(A); Child
 * Welfare Policy Manual 8.4A). The 1996 AFDC rules applied here:
 * - the filing unit: parents and siblings in the home are counted (45 CFR 206.10(a)(1)(vii));
 * - a stepparent's or a minor parent's parent's income is deemed after their own allowances
 *   (45 CFR 233.20(a)(3)(xiv) and (xviii));
 * - earned income disregards: the work expense, $30 and one third for recent recipients, dependent
 *   care, and a dependent child's earnings as a full-time student (42 U.S.C. 602(a)(8) as in effect
 *   on July 16, 1996; 45 CFR 233.20(a)(11));
 * - the first $50 of child support (602(a)(8)(A)(vi));
 * - the gross income limit of 185 percent of the need standard (602(a)(18)).
 *
 * The amounts below are the federal 1996 amounts (integer cents). A State whose 1996 plan used
 * other values (for example a different dependent care maximum) changes this table; the need
 * standard itself is `ive.afdc-need-standard` (STATE-SPECIFIC, synthetic placeholder).
 */
export const AFDC_INCOME_RULES: DecisionTable = {
  key: 'ive.afdc-income-rules',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['rule'],
  outputs: ['value'],
  rules: [
    { id: 'work-expense-cents', when: [{ eq: 'work-expense-cents' }], then: { value: 9_000 } },
    { id: 'thirty-cents', when: [{ eq: 'thirty-cents' }], then: { value: 3_000 } },
    /** `recent-recipients`: $30 and one third only when the unit received AFDC in the last four months; `never`. */
    { id: 'thirty-and-third', when: [{ eq: 'thirty-and-third' }], then: { value: 'recent-recipients' } },
    { id: 'dependent-care-cents', when: [{ eq: 'dependent-care-cents' }], then: { value: 17_500 } },
    {
      id: 'dependent-care-young-cents',
      when: [{ eq: 'dependent-care-young-cents' }],
      then: { value: 20_000 },
    },
    /** A child in care younger than this age (years) has the higher dependent care maximum. */
    { id: 'dependent-care-young-age', when: [{ eq: 'dependent-care-young-age' }], then: { value: 2 } },
    { id: 'child-support-cents', when: [{ eq: 'child-support-cents' }], then: { value: 5_000 } },
    { id: 'gross-income-percent', when: [{ eq: 'gross-income-percent' }], then: { value: 185 } },
    /** `yes`: a counted child's earnings while a full-time student are disregarded. */
    { id: 'student-earnings', when: [{ eq: 'student-earnings' }], then: { value: 'yes' } },
  ],
};

/**
 * How a member's income is treated, by relationship to the child and assistance-unit membership:
 * `count` (in the unit), `deem` (a stepparent or a minor parent's parent outside the unit) or
 * `exclude` (for example a sibling on SSI, or an unrelated adult).
 */
export const AFDC_MEMBER_TREATMENT: DecisionTable = {
  key: 'ive.afdc-member-treatment',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['role', 'inUnit'],
  outputs: ['treatment'],
  rules: [
    // A parent in the home is always in the filing unit (45 CFR 206.10(a)(1)(vii)).
    { id: 'parent', when: [{ eq: 'parent' }, { any: true }], then: { treatment: 'count' } },
    { id: 'in-unit', when: [{ any: true }, { eq: true }], then: { treatment: 'count' } },
    { id: 'stepparent', when: [{ eq: 'stepparent' }, { eq: false }], then: { treatment: 'deem' } },
    {
      id: 'minor-parent-parent',
      when: [{ eq: 'minor-parent-parent' }, { eq: false }],
      then: { treatment: 'deem' },
    },
    { id: 'other', when: [{ any: true }, { any: true }], then: { treatment: 'exclude' } },
  ],
};

/**
 * Monthly conversion of an income amount: monthly = amount × numerator ÷ denominator (AFDC 4.3 weeks
 * a month). The keys are the person Finance tab's code table `income-frequency` (increment 160 adds
 * twice-a-month and quarterly there); income sources are its `income-source` table.
 */
export const INCOME_FREQUENCY: DecisionTable = {
  key: 'ive.income-frequency',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['frequency'],
  outputs: ['numerator', 'denominator'],
  rules: [
    { id: 'weekly', when: [{ eq: 'weekly' }], then: { numerator: 43, denominator: 10 } },
    { id: 'every-two-weeks', when: [{ eq: 'every-two-weeks' }], then: { numerator: 43, denominator: 20 } },
    { id: 'twice-a-month', when: [{ eq: 'twice-a-month' }], then: { numerator: 2, denominator: 1 } },
    { id: 'monthly', when: [{ eq: 'monthly' }], then: { numerator: 1, denominator: 1 } },
    { id: 'quarterly', when: [{ eq: 'quarterly' }], then: { numerator: 1, denominator: 3 } },
    { id: 'yearly', when: [{ eq: 'yearly' }], then: { numerator: 1, denominator: 12 } },
  ],
};

export const DEEMING_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'afdc-member-role',
    label: 'Relationship to the child (removal home)',
    values: [
      { key: 'child', label: 'The child' },
      { key: 'parent', label: 'Parent' },
      { key: 'sibling', label: 'Sibling' },
      { key: 'stepparent', label: 'Stepparent' },
      { key: 'minor-parent-parent', label: "Parent of a minor parent (the child's grandparent)" },
      { key: 'other', label: 'Other member of the household' },
    ],
  },
  {
    key: 'afdc-deeming-treatment',
    label: 'How a member’s income is treated',
    values: [
      { key: 'count', label: 'Counted (in the assistance unit)' },
      { key: 'deem', label: 'Deemed (stepparent or grandparent)' },
      { key: 'exclude', label: 'Not counted' },
    ],
  },
  {
    // Increment 183 (FD 11 img4 "Data Source"): where an income row on the worksheet came from.
    key: 'ive-income-data-source',
    label: 'Income data source (IV-E)',
    values: [
      { key: 'ccwis', label: 'CCWIS (entered on the worksheet)' },
      { key: 'person-finance', label: 'Person › Finance income' },
    ],
  },
];

export const DEEMING_RULES = [AFDC_INCOME_RULES, AFDC_MEMBER_TREATMENT, INCOME_FREQUENCY] as const;
