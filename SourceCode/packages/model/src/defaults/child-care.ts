import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Child-care payments for a child in placement (increment 160). The specification places child care
 * among the ancillary types of the "Ancillary and allowance rate schedule" (model2.json
 * `finance-ancillary-rate-schedule`: ancillary type, age band, allowance amount, caps) and tracks
 * "childcare changes and age-related milestones" in payments (FR7); it does not define the rate
 * method. The product calculates the authorised amount of a `child-care` ancillary payment from
 * these tables:
 * - `finance.child-care-age-band`: the child's age in months on the first day of care picks a band;
 * - `finance.child-care-rate`: the full-day rate by provider type and age band;
 * - `finance.child-care-region`: a percentage of the rate by region (county group);
 * - `finance.child-care-unit`: each unit of care as a fraction of a full day, and the most units a
 *   month.
 *
 * ALL AMOUNTS ARE SYNTHETIC PLACEHOLDERS (agency configuration): an agency loads its own child-care
 * rate schedule (often its CCDF market-rate survey rates, 45 CFR 98.45) before production use.
 */
export const CHILD_CARE_AGE_BAND: DecisionTable = {
  key: 'finance.child-care-age-band',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['ageMonths'],
  outputs: ['band'],
  rules: [
    { id: 'infant', when: [{ lt: 18 }], then: { band: 'infant' } },
    { id: 'toddler', when: [{ lt: 36 }], then: { band: 'toddler' } },
    { id: 'preschool', when: [{ lt: 72 }], then: { band: 'preschool' } },
    // Under 13 (the CCDF age limit, 45 CFR 98.20(a)(1)); older children are not paid child care.
    { id: 'school-age', when: [{ lt: 156 }], then: { band: 'school-age' } },
    { id: 'too-old', when: [{ any: true }], then: { band: 'none' } },
  ],
};

const rate = (provider: string, band: string, cents: number) => ({
  id: `${provider}-${band}`,
  when: [{ eq: provider }, { eq: band }],
  then: { fullDayCents: cents },
});

/** SYN placeholder full-day rates in cents. */
export const CHILD_CARE_RATE: DecisionTable = {
  key: 'finance.child-care-rate',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['providerType', 'band'],
  outputs: ['fullDayCents'],
  rules: [
    rate('licensed-center', 'infant', 5_200),
    rate('licensed-center', 'toddler', 4_800),
    rate('licensed-center', 'preschool', 4_200),
    rate('licensed-center', 'school-age', 3_500),
    rate('licensed-family', 'infant', 4_400),
    rate('licensed-family', 'toddler', 4_000),
    rate('licensed-family', 'preschool', 3_600),
    rate('licensed-family', 'school-age', 3_000),
    rate('license-exempt', 'infant', 2_600),
    rate('license-exempt', 'toddler', 2_400),
    rate('license-exempt', 'preschool', 2_200),
    rate('license-exempt', 'school-age', 1_800),
  ],
};

/** SYN placeholder regional percentage of the rate. */
export const CHILD_CARE_REGION: DecisionTable = {
  key: 'finance.child-care-region',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['region'],
  outputs: ['percent'],
  rules: [
    { id: 'syn-metro', when: [{ eq: 'syn-metro' }], then: { percent: 115 } },
    { id: 'other', when: [{ any: true }], then: { percent: 100 } },
  ],
};

/** A unit as numerator ÷ denominator of a full day, and the most units paid a month (SYN placeholders). */
export const CHILD_CARE_UNIT: DecisionTable = {
  key: 'finance.child-care-unit',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['unit'],
  outputs: ['numerator', 'denominator', 'maxPerMonth'],
  rules: [
    { id: 'full-day', when: [{ eq: 'full-day' }], then: { numerator: 1, denominator: 1, maxPerMonth: 23 } },
    // Fewer than five hours of care in a day.
    { id: 'part-day', when: [{ eq: 'part-day' }], then: { numerator: 1, denominator: 2, maxPerMonth: 23 } },
    { id: 'hour', when: [{ eq: 'hour' }], then: { numerator: 1, denominator: 10, maxPerMonth: 230 } },
    { id: 'week', when: [{ eq: 'week' }], then: { numerator: 5, denominator: 1, maxPerMonth: 5 } },
  ],
};

export const CHILD_CARE_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'child-care-provider-type',
    label: 'Child-care provider type',
    values: [
      { key: 'licensed-center', label: 'Licensed child-care center' },
      { key: 'licensed-family', label: 'Licensed family child-care home' },
      { key: 'license-exempt', label: 'License-exempt provider (relative or in-home)' },
    ],
  },
  {
    key: 'child-care-unit',
    label: 'Unit of child care',
    values: [
      { key: 'full-day', label: 'Full days' },
      { key: 'part-day', label: 'Part days (under five hours)' },
      { key: 'hour', label: 'Hours' },
      { key: 'week', label: 'Weeks' },
    ],
  },
  {
    key: 'child-care-region',
    label: 'Child-care rate region',
    // SYN placeholders: an agency lists its own regions or counties.
    values: [
      { key: 'syn-statewide', label: 'Statewide (SYN placeholder)' },
      { key: 'syn-metro', label: 'Metropolitan counties (SYN placeholder)' },
    ],
  },
  {
    key: 'child-care-age-band',
    label: 'Child-care age band',
    values: [
      { key: 'infant', label: 'Infant (under 18 months)' },
      { key: 'toddler', label: 'Toddler (18 months to 3 years)' },
      { key: 'preschool', label: 'Preschool (3 to 5 years)' },
      { key: 'school-age', label: 'School age (6 to 12 years)' },
      { key: 'none', label: '13 or older: not paid' },
    ],
  },
];

export const CHILD_CARE_RULES = [
  CHILD_CARE_AGE_BAND,
  CHILD_CARE_RATE,
  CHILD_CARE_REGION,
  CHILD_CARE_UNIT,
] as const;
