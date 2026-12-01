import { describe, expect, it } from 'vitest';
import { claimableIn, findingsOn, monthOutcome, monthStates } from './ive-claiming.js';
import { criterion } from './ive-components.js';
import { evaluateInitial } from './ive-initial.js';
import { ageAt, matches } from './ive-rows.js';
import { inCareTwelveMonths } from './ive-view.js';

/** Increment 188: IVE-FC-33 month-level claiming, IVE-FC-5 removal age, FC-4 search, FC-73. */
describe('IV-E month-level claiming (IVE-FC-33, S3-MX r12–r14)', () => {
  const params = { assetLimit: 10_000, ageLimit: 18, reasonableEffortsDays: 60, vpaDays: 180 };
  const order = (orderedOn: string, ctw: boolean | null, re: boolean | null) => ({
    orderedOn,
    contraryToWelfare: ctw,
    reasonableEffortsPrevent: re,
    bestInterest: null,
  });
  const court = (orders: ReturnType<typeof order>[]) =>
    evaluateInitial(
      {
        removedOn: '2026-03-20',
        today: '2026-06-01',
        manner: 'court-ordered',
        safeHaven: false,
        ageAtRemoval: 5,
        usCitizen: 'yes',
        orders,
        worksheet: { agencyResponsible: 'yes' },
        income: null,
        assetsCents: null,
        placement: 'licensed',
      },
      params,
    );

  it('dates the CTW and RE findings and takes the later one', () => {
    expect(findingsOn(court([order('2026-03-21', true, null), order('2026-04-10', null, true)]))).toBe(
      '2026-04-10',
    );
    expect(findingsOn(court([order('2026-03-21', true, true)]))).toBe('2026-03-21');
    expect(findingsOn(court([]))).toBeNull();
    expect(findingsOn([criterion('court-ctw', 'court-order', 'CTW', 'fail', '')])).toBeNull();
  });

  it('marks the months before the finding month and stops at the first period end or the exit', () => {
    const months = monthStates('2026-03-20', null, '2026-05-02');
    expect(months).toHaveLength(12);
    expect(months.slice(0, 3)).toEqual([
      { month: '2026-03', state: 'before-findings' },
      { month: '2026-04', state: 'before-findings' },
      { month: '2026-05', state: 'findings-met' },
    ]);
    expect(months[11]).toEqual({ month: '2027-02', state: 'findings-met' });
    expect(monthStates('2026-11-20', '2027-01-05', null)).toEqual([
      { month: '2026-11', state: 'findings-met' },
      { month: '2026-12', state: 'findings-met' },
      { month: '2027-01', state: 'findings-met' },
    ]);
  });

  it('a month that is not claimable is eligible but not reimbursable; funding reads the month', () => {
    expect(monthOutcome('eligible-reimbursable', false)).toBe('eligible-non-reimbursable');
    expect(monthOutcome('eligible-reimbursable', true)).toBe('eligible-reimbursable');
    expect(monthOutcome('eligible-non-reimbursable', false)).toBe('eligible-non-reimbursable');
    const months = [
      { month: '2026-03', claimable: false, outcome: 'eligible-non-reimbursable', reason: '' },
      { month: '2026-04', claimable: true, outcome: 'eligible-reimbursable', reason: '' },
    ];
    expect(claimableIn(months, '2026-03-01')).toBe(false);
    expect(claimableIn(months, '2026-04')).toBe(true);
    expect(claimableIn(months, '2027-09-01')).toBe(true);
    expect(claimableIn(months, undefined)).toBe(true);
    expect(claimableIn(null, '2026-03-01')).toBe(true);
  });
});

describe('IV-E dashboard rows (IVE-FC-4, FC-5)', () => {
  it('removal age in years and months', () => {
    expect(ageAt('2019-05-10', '2026-08-09')).toEqual({ years: 7, months: 2 });
    expect(ageAt('2019-05-10', '2026-08-10')).toEqual({ years: 7, months: 3 });
    expect(ageAt('2026-08-10', '2026-08-01')).toEqual({ years: 0, months: 0 });
  });

  it('every search field given must match', () => {
    const row = {
      child: { personNumber: 'SYN-P-77', givenName: 'Avery', familyName: 'Testcase', county: 'Demo County' },
      jurisdiction: 'SYN County A',
      removedOn: '2026-03-20',
      outcome: null,
    } as unknown as Parameters<typeof matches>[1] & Parameters<typeof matches>[0];
    expect(matches(row, {})).toBe(true);
    expect(matches(row, { clientId: 'p-77', first: 'av', last: 'TEST' })).toBe(true);
    expect(matches(row, { status: 'pending', removedOn: '2026-03-20', county: 'county a' })).toBe(true);
    expect(matches(row, { status: 'ineligible' })).toBe(false);
    expect(matches(row, { removedOn: '2026-03-21' })).toBe(false);
  });
});

describe('Has the child been in foster care for 12 months or more? (IVE-FC-73)', () => {
  const placement = (startOn: string, kind: 'placement' | 'living' = 'placement') =>
    ({ kind, startOn }) as never;
  it('counts from the first placement to the period end, the exit or today', () => {
    const inh = { removedOn: '2025-03-01', exitOn: null, today: '2026-11-02' };
    expect(inCareTwelveMonths({ ...inh, placements: [placement('2025-03-02')] }, '2026-02-28')).toEqual({
      answer: false,
      since: '2025-03-02',
      asOf: '2026-02-28',
    });
    expect(inCareTwelveMonths({ ...inh, placements: [placement('2025-03-02')] }, '2026-03-31').answer).toBe(
      true,
    );
    expect(
      inCareTwelveMonths(
        { ...inh, exitOn: '2025-12-01', placements: [placement('2025-03-02')] },
        '2026-03-31',
      ).answer,
    ).toBe(false);
    expect(
      inCareTwelveMonths({ ...inh, placements: [placement('2024-01-01', 'living')] }, '2026-03-31'),
    ).toMatchObject({ since: '2025-03-01', answer: true });
  });
});
