import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Foster care maintenance payments (model2.json `maintenance-payment`, FD 14; increment 14). Each
 * placement month is validated by the family worker or supervisor against the rules (the reference
 * let the browser write the verdict, pass10 V-series); the fiscal worker builds the monthly run from
 * validated months; the fiscal supervisor approves it. The funding source comes from the child's
 * approved Title IV-E determination (the reference's payments never read eligibility, C72).
 *
 * Board rates are STATE-SPECIFIC: the values below are synthetic placeholders.
 */
export const PAYMENT_RUN: WorkflowDefinition = {
  key: 'finance.payment-run',
  version: 1,
  initial: 'draft',
  states: [
    { key: 'draft', label: 'Draft' },
    { key: 'submitted', label: 'Waiting for the fiscal supervisor' },
    { key: 'returned', label: 'Returned for changes' },
    { key: 'approved', label: 'Approved (final)', terminal: true },
    { key: 'cancelled', label: 'Cancelled', terminal: true },
  ],
  transitions: [
    {
      action: 'submit',
      from: ['draft', 'returned'],
      to: 'submitted',
      roles: ['finance.payment.use'],
      guards: ['has-payments'],
    },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: ['finance.payment.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['finance.payment.approve'] },
    { action: 'cancel', from: ['draft', 'returned'], to: 'cancelled', roles: ['finance.payment.use'] },
  ],
};

/** One effective period of the board rates (dates as YYYYMMDD numbers, the rule input). */
interface RatePeriod {
  readonly id: string;
  readonly from: number;
  readonly to: number;
  /** Added to every placeholder rate of the period, in cents a day. */
  readonly step: number;
}
const OPEN_END = 99_991_231;
const PERIODS: readonly RatePeriod[] = [
  { id: 'fy25', from: 20_240_701, to: 20_250_630, step: -100 },
  { id: 'fy26', from: 20_250_701, to: OPEN_END, step: 0 },
];
const BANDS: readonly { id: string; min: number; max: number; daily: number; clothing: number }[] = [
  { id: '0-5', min: 0, max: 5, daily: 2400, clothing: 0 },
  { id: '6-12', min: 6, max: 12, daily: 2700, clothing: 15_000 },
  { id: '13-plus', min: 13, max: 20, daily: 3000, clothing: 20_000 },
];

/**
 * One rate row: the decision inputs (setting, age, service date) and the CJAMS rate columns (FD 14
 * image 23: Rate Type, Placement Structure/Service, Effective Start/End, Minimum/Maximum Age, Monthly
 * Rate, Per Diem Rate, Maximum Clothing Allowance, Monthly Stipend Rate, Monthly Differential Rate).
 * The monthly rate is the per diem times 30.4 (placeholder; STATE-SPECIFIC like every value here).
 */
function rateRow(setting: string, band: (typeof BANDS)[number], period: RatePeriod, daily: number) {
  return {
    id: `${setting}-${band.id}-${period.id}`,
    when: [
      { eq: setting },
      { between: [band.min, band.max] as [number, number] },
      { between: [period.from, period.to] as [number, number] },
    ],
    then: {
      dailyRateCents: daily,
      rateType: 'room-board-clothing',
      effectiveFrom: period.from,
      effectiveTo: period.to === OPEN_END ? null : period.to,
      minAge: band.min,
      maxAge: band.max,
      monthlyRateCents: Math.round(daily * 30.4),
      clothingAllowanceCents: band.clothing,
      stipendCents: 0,
      differentialCents: 0,
    },
  };
}

/**
 * Board rates (FD 14 "Foster Care Rate", image 23; increment 187: FIN-PAY-15, FIN-PAY-16): rate rows
 * keyed by placement structure (the product's placement setting) × age band × effective period; the
 * rate of a month is chosen by its service date, not by the table version in force when the month is
 * validated. Each row carries the CJAMS rate columns. Residential and group settings are paid through
 * provider contracts, not the board rate (rate 0 = not paid here; FIN-PAY-17 is a product owner
 * question). Synthetic placeholder values: STATE-SPECIFIC (Q14-3: the agency loads its own).
 * Version 1 had (setting, age) only.
 */
export const BOARD_RATE: DecisionTable = {
  key: 'finance.board-rate',
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['setting', 'age', 'serviceDate'],
  outputs: [
    'dailyRateCents',
    'rateType',
    'effectiveFrom',
    'effectiveTo',
    'minAge',
    'maxAge',
    'monthlyRateCents',
    'clothingAllowanceCents',
    'stipendCents',
    'differentialCents',
  ],
  rules: [
    ...['foster-family-relative', 'foster-family-non-relative', 'pre-adoptive-home'].flatMap((s) =>
      PERIODS.flatMap((p) => BANDS.map((b) => rateRow(s, b, p, b.daily + p.step))),
    ),
    ...PERIODS.map((p) =>
      rateRow(
        'supervised-independent-living',
        { id: 'all', min: 0, max: 20, daily: 0, clothing: 0 },
        p,
        2000 + p.step,
      ),
    ),
    {
      id: 'not-board-rate',
      when: [{ any: true }, { any: true }, { any: true }],
      then: { dailyRateCents: 0 },
    },
  ],
};

/**
 * Increment 187 (FD 14 image 18 Funding Source Allocation, FIN-PAY-19): the federal share of a
 * Title IV-E foster care maintenance payment (the state's FMAP) for the allocation history; the rest is
 * state and county funds. Placeholder: STATE-SPECIFIC (Q187-2).
 */
export const FUNDING_ALLOCATION: DecisionTable = {
  key: 'finance.funding-allocation',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['parameter'],
  outputs: ['value'],
  rules: [{ id: 'ive-federal-percent', when: [{ eq: 'ive-federal-percent' }], then: { value: 50 } }],
};

/** Validation parameters: the oldest age a maintenance payment is made for (extended care to 21). */
export const VALIDATION_PARAMETERS: DecisionTable = {
  key: 'finance.validation-parameters',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['parameter'],
  outputs: ['value'],
  rules: [{ id: 'max-age', when: [{ eq: 'max-age' }], then: { value: 21 } }],
};

export const FINANCE_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'funding-source',
    label: 'Funding source',
    values: [
      { key: 'title-iv-e', label: 'Title IV-E (federal share claimable)' },
      { key: 'state', label: 'State and county funds' },
    ],
  },
  {
    // FD 14 image 23: Rate Type (Room & Board/Clothing).
    key: 'board-rate-type',
    label: 'Rate type',
    values: [{ key: 'room-board-clothing', label: 'Room & Board/Clothing' }],
  },
];

export const FINANCE_WORKFLOWS = [PAYMENT_RUN] as const;
export const FINANCE_RULES = [BOARD_RATE, VALIDATION_PARAMETERS, FUNDING_ALLOCATION] as const;
