import { IVE_VIEW } from './fixtures-ive';

/** Increment 160: deemed income on a IV-E determination and the child-care calculator, synthetic. */
export const DEEMED_INCOME = {
  month: '2026-08',
  unitSize: 2,
  needStandardCents: 43_700,
  grossIncomeCents: 87_300,
  grossLimitCents: 80_845,
  grossTestMet: false,
  deemedIncomeCents: 87_300,
  countableIncomeCents: 87_300,
  incomeTestMet: false,
  members: [
    {
      key: 'mother',
      label: 'SYN mother',
      treatment: 'count',
      grossEarnedCents: 0,
      grossUnearnedCents: 0,
      toUnitCents: 0,
    },
    {
      key: 'child',
      label: 'SYN child',
      treatment: 'count',
      grossEarnedCents: 0,
      grossUnearnedCents: 0,
      toUnitCents: 0,
    },
    {
      key: 'step',
      label: 'SYN stepparent',
      treatment: 'deem',
      grossEarnedCents: 150_000,
      grossUnearnedCents: 0,
      toUnitCents: 87_300,
    },
  ],
  trace: [
    {
      member: 'SYN stepparent',
      step: 'monthly',
      label: 'employment (monthly) as a monthly amount',
      amountCents: 150_000,
      ref: 'ive.income-frequency',
    },
    {
      member: 'SYN stepparent',
      step: 'deem-work',
      label: 'Less the work expense disregard',
      amountCents: -9_000,
      ref: '42 U.S.C. 602(a)(8)(A)(ii) (1996)',
    },
    {
      member: 'SYN stepparent',
      step: 'deemed',
      label: 'Deemed to the assistance unit',
      amountCents: 87_300,
      ref: '45 CFR 233.20(a)(3)(xiv)',
    },
    {
      member: null,
      step: 'countable',
      label: 'Countable income of the unit (with deemed income)',
      amountCents: 87_300,
      ref: '42 U.S.C. 672(a)(3)(A)',
    },
  ],
  ruleRefs: ['ive.afdc-income-rules@v1', 'ive.afdc-member-treatment@v1', 'ive.afdc-need-standard@v2'],
};

const HOUSEHOLD = {
  month: '2026-08',
  members: [
    { key: 'mother', label: 'SYN mother', role: 'parent', inUnit: true, incomes: [] },
    { key: 'child', label: 'SYN child', role: 'child', inUnit: true, incomes: [] },
    {
      key: 'step',
      label: 'SYN stepparent',
      role: 'stepparent',
      inUnit: false,
      incomes: [{ source: 'employment', earned: true, frequency: 'monthly', amountCents: 150_000 }],
      dependentsOutsideUnit: 1,
      paidOutCents: 10_000,
    },
  ],
};

export const IVE_DEEMED_VIEW = {
  ...IVE_VIEW,
  id: '0199c000-0000-7000-8000-0000000160i1',
  household: HOUSEHOLD,
  deemedIncome: DEEMED_INCOME,
};
/** The IV-E supervisor's read of the same determination. */
export const IVE_DEEMED_SUPERVISOR_VIEW = {
  ...IVE_DEEMED_VIEW,
  id: '0199c000-0000-7000-8000-0000000160i2',
  status: 'submitted',
  statusLabel: 'Waiting for the IV-E supervisor',
  isSpecialist: false,
};

export const CHILD_CARE_CALCULATION = {
  providerType: 'licensed-family',
  unit: 'full-day',
  quantity: 10,
  region: 'syn-statewide',
  ageMonths: 91,
  result: {
    band: 'school-age',
    fullDayCents: 3_000,
    regionPercent: 100,
    unitRateCents: 3_000,
    unit: 'full-day',
    quantity: 10,
    months: 1,
    maxQuantity: 23,
    amountCents: 30_000,
    trace: [
      {
        label: 'Age band',
        value: 'school-age (91 months on 2026-09-01)',
        ref: 'finance.child-care-age-band',
      },
      { label: 'Full-day rate', value: '$30.00 (licensed-family)', ref: 'finance.child-care-rate' },
      { label: 'Authorised amount', value: '$300.00', ref: 'finance.child-care-rate' },
    ],
    ruleRefs: ['finance.child-care-rate@v1', 'finance.child-care-unit@v1'],
  },
};

export const CALCULATOR_CODES: Record<string, { key: string; label: string }[]> = {
  'afdc-member-role': [
    { key: 'child', label: 'The child' },
    { key: 'parent', label: 'Parent' },
    { key: 'stepparent', label: 'Stepparent' },
  ],
  'income-source': [
    { key: 'employment', label: 'Employment' },
    { key: 'child-support', label: 'Child support' },
  ],
  'income-frequency': [
    { key: 'weekly', label: 'Weekly' },
    { key: 'monthly', label: 'Monthly' },
  ],
  'child-care-provider-type': [
    { key: 'licensed-center', label: 'Licensed child-care center' },
    { key: 'licensed-family', label: 'Licensed family child-care home' },
  ],
  'child-care-unit': [
    { key: 'full-day', label: 'Full days' },
    { key: 'hour', label: 'Hours' },
  ],
  'child-care-region': [{ key: 'syn-statewide', label: 'Statewide (SYN placeholder)' }],
};

/** Mocked routes (GET and the two calculations, which the mock answers for any method). */
export const CALCULATOR_ROUTES: Record<string, unknown> = {
  [`/eligibility/determinations/${IVE_DEEMED_VIEW.id}`]: IVE_DEEMED_VIEW,
  [`/eligibility/determinations/${IVE_DEEMED_SUPERVISOR_VIEW.id}`]: IVE_DEEMED_SUPERVISOR_VIEW,
  [`/eligibility/determinations/${IVE_DEEMED_VIEW.id}/household/preview`]: DEEMED_INCOME,
  '/finance/placements/pl2/child-care/calculate': CHILD_CARE_CALCULATION,
};
