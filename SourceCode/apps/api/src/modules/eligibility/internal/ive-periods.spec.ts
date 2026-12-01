import { IVE_REDETERMINATION_OUTCOME } from '@ccwis/model';
import { evaluate as decide } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import type { Criterion, IveParameters } from './ive-components.js';
import { annualPeriodOf, birthdayAt, findingWindow, reviewPeriods } from './ive-periods.js';
import { evaluateRedetermination, NO_CONDITION, type RedeterminationFacts } from './ive-redet.js';

/** Increment 191 (IVE-FC-79; S3-MX r28–r36 "18 birthday" and "18-21 Redet"). Synthetic dates. */
describe('the review period holding the 18th birthday is split at the birthday', () => {
  it('ends the day before the birthday; the next starts on it; annual boundaries do not move', () => {
    expect(reviewPeriods('2026-08-19', null, '2027-09-01', 0, '2026-09-02')).toEqual([
      { periodNo: 1, start: '2026-08-19', end: '2026-09-01' },
      { periodNo: 2, start: '2026-09-02', end: '2027-07-31' },
      { periodNo: 3, start: '2027-08-01', end: '2028-07-31' },
    ]);
  });
  it('no split when the birthday is a period start, or outside the listed periods', () => {
    expect(reviewPeriods('2026-08-19', null, '2026-11-02', 0, '2026-08-19')).toEqual([
      { periodNo: 1, start: '2026-08-19', end: '2027-07-31' },
    ]);
    expect(reviewPeriods('2026-08-19', null, '2026-11-02', 0, '2030-01-05')).toHaveLength(1);
  });
  it('an exit before the birthday ends the period on the exit date and nothing follows', () => {
    expect(reviewPeriods('2026-08-19', '2026-08-25', '2026-11-02', 0, '2026-09-02')).toEqual([
      { periodNo: 1, start: '2026-08-19', end: '2026-08-25' },
    ]);
  });
  it('the yearly court finding is looked for across the annual period of either part', () => {
    const annual = annualPeriodOf('2026-08-19', 0, '2026-09-02');
    expect(annual).toEqual({ periodNo: 1, start: '2026-08-19', end: '2027-07-31' });
    const window = (start: string, end: string) => findingWindow({ start, end }, annual, '2026-09-02');
    expect(window('2026-08-19', '2026-09-01')).toEqual({ start: '2026-08-19', end: '2027-07-31' });
    expect(window('2026-09-02', '2027-07-31')).toEqual({ start: '2026-08-19', end: '2027-07-31' });
    expect(findingWindow({ start: '2027-08-01', end: '2028-07-31' }, annual, null)).toEqual({
      start: '2027-08-01',
      end: '2028-07-31',
    });
  });
  it('the birthday a number of years on (29 February → 1 March)', () => {
    expect(birthdayAt('2008-09-02', 18)).toBe('2026-09-02');
    expect(birthdayAt('2008-02-29', 18)).toBe('2026-03-01');
    expect(birthdayAt('2004-02-29', 20)).toBe('2024-02-29');
  });
});

const P: IveParameters = {
  assetLimit: 10000,
  ageLimit: 18,
  reasonableEffortsDays: 60,
  vpaDays: 180,
  relativeMonths: 6,
  extensionAge: 21,
  extensionConditions: ['secondary-education', 'post-secondary', 'employment'],
};
/** The part of period 1 from the 18th birthday, with the REFPP finding before the birthday. */
const birthdayPart: RedeterminationFacts = {
  periodNo: 2,
  periodStart: '2026-09-02',
  periodEnd: '2027-07-31',
  findingFrom: '2026-08-19',
  findingTo: '2027-07-31',
  basePeriodNo: 1,
  today: '2027-08-15',
  removedOn: '2026-08-19',
  manner: 'court-ordered',
  initialOutcome: 'eligible-reimbursable',
  ageAtPeriodStart: 18,
  orders: [
    {
      orderedOn: '2026-08-28',
      contraryToWelfare: null,
      reasonableEffortsPrevent: null,
      reasonableEffortsPermanency: true,
      bestInterest: null,
    },
  ],
  worksheet: { agencyResponsible: 'yes', lapse: 'no' },
  placement: 'licensed',
};
const values = (cs: Criterion[]) => Object.fromEntries(cs.map((c) => [c.key, c.result]));
const outcome = (f: Partial<RedeterminationFacts>, p: IveParameters = P) =>
  decide(IVE_REDETERMINATION_OUTCOME, values(evaluateRedetermination({ ...birthdayPart, ...f }, p)))
    .outputs[0]?.['outcome'];

describe('the 18–21 condition from the birthday (S3-MX r28–r31)', () => {
  it('a qualifying condition: eligible reimbursable (r28), with the finding made before the birthday', () => {
    expect(outcome({ extensionCondition: 'employment' })).toBe('eligible-reimbursable');
  });
  it('no qualifying condition: eligible non-reimbursable (r31, r36)', () => {
    expect(outcome({ extensionCondition: NO_CONDITION })).toBe('eligible-non-reimbursable');
  });
  it('not yet recorded: incomplete', () => {
    expect(outcome({ extensionCondition: null })).toBe('incomplete');
  });
  it('an agency that does not extend foster care: ineligible from the birthday', () => {
    expect(outcome({ extensionCondition: null }, { ...P, extensionAge: 18 })).toBe('ineligible');
  });
});
