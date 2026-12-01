import { evaluate } from '@ccwis/engine-rules';
import { PRODUCT_DEFAULTS } from '@ccwis/model';
import { describe, expect, it } from 'vitest';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { readAgreementType, readRateCapRule, readSubsidyParameters } from './subsidy-parameters.js';
import {
  addYears,
  agreementEndOn,
  autoSuspensionStart,
  boardRateMonthlyCents,
  checkRateCap,
  dailyRateCents,
  defaultRateEnd,
  endRatePeriodEarly,
  formatDollars,
  latestExtensionEnd,
  monthAmountCents,
  nextRateBegin,
  placementOverlapsSubsidy,
  type RatePeriodLike,
  ratePeriodDays,
  SUBSIDY_PARAMETER_DEFAULTS,
  suspendedOn,
  validateExtension,
  validateRatePeriod,
  validateSuspension,
} from './subsidy-rates.js';

/** Increment 271 (ADR-014): the pure subsidy rules. Synthetic values; the dates are the videos'. */
const codes = (v: { code: string }[]) => v.map((x) => x.code);

describe('daily rate and month amounts (Q9)', () => {
  it('is monthly × 12 / 365 rounded half up to a whole cent', () => {
    expect(dailyRateCents(55_000)).toBe(1808); // 1808.22
    expect(dailyRateCents(50_000)).toBe(1644); // 1643.84
    expect(dailyRateCents(0)).toBe(0);
    expect(dailyRateCents(15)).toBe(0); // 0.49
    expect(dailyRateCents(16)).toBe(1); // 0.53
    // With 12 / 365 a tie cannot happen (24 × monthly is even, 365 is odd); the rule still rounds a tie up.
    expect(dailyRateCents(3, { monthsPerYear: 1, daysPerYear: 2 })).toBe(2);
    expect(dailyRateCents(1, { monthsPerYear: 1, daysPerYear: 2 })).toBe(1);
  });

  it('refuses amounts that are not whole, non-negative cents', () => {
    expect(() => dailyRateCents(-1)).toThrow(RangeError);
    expect(() => dailyRateCents(10.5)).toThrow(RangeError);
  });

  it('pays the monthly amount for a whole month, whatever its length', () => {
    for (const days of [28, 29, 30, 31])
      expect(monthAmountCents({ monthlyCents: 55_000, payableDays: days, daysInMonth: days })).toBe(55_000);
  });

  it('pays daily rate × days for a partial month, never more than the monthly amount', () => {
    expect(monthAmountCents({ monthlyCents: 55_000, payableDays: 30, daysInMonth: 31 })).toBe(54_240);
    expect(monthAmountCents({ monthlyCents: 55_000, payableDays: 15, daysInMonth: 30 })).toBe(27_120);
    expect(monthAmountCents({ monthlyCents: 55_000, payableDays: 1, daysInMonth: 28 })).toBe(1808);
    expect(monthAmountCents({ monthlyCents: 55_000, payableDays: 0, daysInMonth: 31 })).toBe(0);
    // A daily rate rounded up could pay more than the month: the month caps it.
    expect(monthAmountCents({ monthlyCents: 16, payableDays: 30, daysInMonth: 31 })).toBe(16);
  });

  it('pays every month by the day when the agency turns partial-months-only off', () => {
    const p = { ...SUBSIDY_PARAMETER_DEFAULTS, partialMonthsOnly: false };
    expect(monthAmountCents({ monthlyCents: 55_000, payableDays: 31, daysInMonth: 31 }, p)).toBe(56_048);
    expect(monthAmountCents({ monthlyCents: 55_000, payableDays: 28, daysInMonth: 28 }, p)).toBe(50_624);
  });

  it('refuses payable days outside the month', () => {
    expect(() => monthAmountCents({ monthlyCents: 100, payableDays: 32, daysInMonth: 31 })).toThrow(
      RangeError,
    );
    expect(() => monthAmountCents({ monthlyCents: 100, payableDays: -1, daysInMonth: 31 })).toThrow(
      RangeError,
    );
  });
});

describe('rate cap (Q10)', () => {
  const gap = {
    aboveCap: 'refuse' as const,
    message: 'The monthly amount cannot exceed the foster care rate of {cap}.',
  };
  const adp = { aboveCap: 'state-office-approval' as const, message: 'Above {cap}: state office approval.' };

  it('turns a board rate listed by the day into a month', () => {
    expect(boardRateMonthlyCents({ monthlyRateCents: 90_000, dailyRateCents: 2500 })).toBe(90_000);
    expect(boardRateMonthlyCents({ monthlyRateCents: null, dailyRateCents: 2500 })).toBe(76_042); // 76041.67
  });

  it('formats the cap in dollars', () => {
    expect(formatDollars(123_456)).toBe('$1,234.56');
    expect(formatDollars(5)).toBe('$0.05');
    expect(formatDollars(60_000)).toBe('$600.00');
  });

  it('allows an amount at or below the cap', () => {
    expect(checkRateCap({ monthlyCents: 60_000, capCents: 60_000 }, gap)).toEqual({
      capKnown: true,
      aboveCap: false,
      override: false,
      violation: null,
    });
  });

  it('refuses a guardianship amount above the cap with the configured message', () => {
    const r = checkRateCap(
      {
        monthlyCents: 60_001,
        capCents: 60_000,
        stateOfficeApproved: true,
        stateOfficeApprovedOn: '2025-11-03',
      },
      gap,
    );
    expect(r.violation?.code).toBe('rate-above-cap');
    expect(r.violation?.message).toBe('The monthly amount cannot exceed the foster care rate of $600.00.');
    expect(r.override).toBe(false);
  });

  it('needs state-office approval and its date for an adoption amount above the cap', () => {
    expect(checkRateCap({ monthlyCents: 70_000, capCents: 60_000 }, adp).violation?.code).toBe(
      'rate-state-office-approval-required',
    );
    expect(
      checkRateCap({ monthlyCents: 70_000, capCents: 60_000, stateOfficeApproved: true }, adp).violation
        ?.code,
    ).toBe('rate-state-office-approval-required');
    expect(
      checkRateCap(
        {
          monthlyCents: 70_000,
          capCents: 60_000,
          stateOfficeApproved: true,
          stateOfficeApprovedOn: '2025-12-08',
        },
        adp,
      ),
    ).toEqual({ capKnown: true, aboveCap: true, override: true, violation: null });
  });

  it('leaves the decision to the caller when no cap is known', () => {
    expect(checkRateCap({ monthlyCents: 70_000, capCents: null }, gap)).toMatchObject({
      capKnown: false,
      violation: null,
    });
  });
});

describe('agreement end and extension', () => {
  it('ends on the 18th birthday (GAP1-33: 03/01/2016 → 3/1/2034; ADP3-23: 09/14/2014 → 9/14/2032)', () => {
    expect(agreementEndOn('2016-03-01')).toBe('2034-03-01');
    expect(agreementEndOn('2014-09-14')).toBe('2032-09-14');
  });

  it('moves a 29 February birthday to 1 March in a common year', () => {
    expect(addYears('2008-02-29', 18)).toBe('2026-03-01');
    expect(addYears('2008-02-29', 20)).toBe('2028-02-29');
  });

  it('lets an extension run at most to the day before the 21st birthday', () => {
    expect(latestExtensionEnd('2016-03-01')).toBe('2037-02-28');
    expect(latestExtensionEnd('2008-02-29')).toBe('2029-02-28');
    expect(
      validateExtension({ extendTo: '2037-02-28', currentEndOn: '2034-03-01', birthDate: '2016-03-01' }),
    ).toEqual([]);
    expect(
      codes(
        validateExtension({ extendTo: '2037-03-01', currentEndOn: '2034-03-01', birthDate: '2016-03-01' }),
      ),
    ).toEqual(['extension-after-max-age']);
    expect(
      codes(
        validateExtension({ extendTo: '2034-03-01', currentEndOn: '2034-03-01', birthDate: '2016-03-01' }),
      ),
    ).toEqual(['extension-not-after-end']);
  });
});

describe('rate periods', () => {
  it('defaults the end to begin + 1 year − 1 day (GAP3-11, ADP3-36)', () => {
    expect(defaultRateEnd('2025-01-29')).toBe('2026-01-28');
    expect(defaultRateEnd('2025-11-03')).toBe('2026-11-02');
    expect(ratePeriodDays('2025-01-29', '2026-01-28')).toBe(365);
  });

  it('keeps the default within 365 days when the year holds 29 February', () => {
    expect(defaultRateEnd('2027-03-01')).toBe('2028-02-28');
    expect(defaultRateEnd('2023-03-01')).toBe('2024-02-28');
    expect(defaultRateEnd('2024-02-29')).toBe('2025-02-27');
    for (const begin of ['2027-03-01', '2023-03-01', '2024-02-29', '2024-01-01'])
      expect(ratePeriodDays(begin, defaultRateEnd(begin))).toBe(365);
  });

  const ctx = (periods: RatePeriodLike[] = []) => ({
    agreementStartOn: '2025-01-29',
    agreementEndOn: '2034-03-01',
    periods,
  });
  const approved: RatePeriodLike = {
    id: 'SYN-R1',
    beginOn: '2025-01-29',
    endOn: '2026-01-28',
    approvedEndOn: '2026-01-28',
    status: 'approved',
  };

  it('accepts the video period and the next one', () => {
    expect(validateRatePeriod({ beginOn: '2025-01-29', endOn: '2026-01-28' }, ctx())).toEqual([]);
    expect(validateRatePeriod({ beginOn: '2026-01-29', endOn: '2027-01-28' }, ctx([approved]))).toEqual([]);
  });

  it('refuses a period longer than 365 days, or ending before it begins', () => {
    const long = validateRatePeriod({ beginOn: '2025-01-29', endOn: '2026-01-29' }, ctx());
    expect(codes(long)).toEqual(['rate-period-too-long']);
    expect(long[0]?.facts).toEqual({ days: 366, maxDays: 365 });
    expect(codes(validateRatePeriod({ beginOn: '2025-02-01', endOn: '2025-01-31' }, ctx()))).toEqual([
      'rate-end-before-begin',
    ]);
    expect(validateRatePeriod({ beginOn: '2025-01-29', endOn: '2025-01-29' }, ctx())).toEqual([]);
  });

  it('keeps the period inside the agreement', () => {
    expect(codes(validateRatePeriod({ beginOn: '2025-01-28', endOn: '2025-06-30' }, ctx()))).toEqual([
      'rate-before-agreement-start',
    ]);
    expect(codes(validateRatePeriod({ beginOn: '2033-06-01', endOn: '2034-03-02' }, ctx()))).toEqual([
      'rate-after-agreement-end',
    ]);
    // Without a start yet (guardianship waits for the court order), only the end is checked.
    expect(
      validateRatePeriod(
        { beginOn: '2021-01-01', endOn: '2021-12-31' },
        { ...ctx(), agreementStartOn: null },
      ),
    ).toEqual([]);
  });

  it('refuses an overlap with any period that is not denied', () => {
    expect(
      codes(validateRatePeriod({ beginOn: '2026-01-28', endOn: '2027-01-27' }, ctx([approved]))),
    ).toEqual(['rate-period-overlap']);
    const denied: RatePeriodLike = { ...approved, id: 'SYN-R0', status: 'denied', approvedEndOn: null };
    expect(validateRatePeriod({ beginOn: '2025-01-29', endOn: '2026-01-28' }, ctx([denied]))).toEqual([]);
    // Editing a period does not compare it with itself.
    const own: RatePeriodLike = { ...approved, status: 'incomplete', approvedEndOn: null };
    expect(
      validateRatePeriod({ id: 'SYN-R1', beginOn: '2025-01-29', endOn: '2025-12-31' }, ctx([own])),
    ).toEqual([]);
  });

  it('allows one period incomplete or waiting for approval at a time (ADP3-37)', () => {
    const waiting: RatePeriodLike = { ...approved, status: 'review', approvedEndOn: null };
    expect(codes(validateRatePeriod({ beginOn: '2026-01-29', endOn: '2027-01-28' }, ctx([waiting])))).toEqual(
      ['rate-period-pending'],
    );
    const incomplete: RatePeriodLike = { ...waiting, status: 'incomplete' };
    expect(
      codes(validateRatePeriod({ beginOn: '2026-01-29', endOn: '2027-01-28' }, ctx([incomplete]))),
    ).toEqual(['rate-period-pending']);
  });

  it('ends an approved period early and splits: the approved end stays in force until approval', () => {
    const r = endRatePeriodEarly(approved, '2025-06-30');
    expect(r).toEqual({
      violations: [],
      endOn: '2025-06-30',
      approvedEndOn: '2026-01-28',
      nextBeginOn: '2025-07-01',
    });
    // While the early end waits, the period still covers its approved days and is pending.
    const ending: RatePeriodLike = { ...approved, endOn: '2025-06-30', status: 'review' };
    expect(codes(validateRatePeriod({ beginOn: '2025-07-01', endOn: '2026-06-30' }, ctx([ending])))).toEqual([
      'rate-period-overlap',
      'rate-period-pending',
    ]);
    // Once approved (approved end = new end), the next period may begin the day after.
    const ended: RatePeriodLike = { ...ending, approvedEndOn: '2025-06-30', status: 'approved' };
    expect(validateRatePeriod({ beginOn: '2025-07-01', endOn: '2026-06-30' }, ctx([ended]))).toEqual([]);
    expect(nextRateBegin('2025-01-29', [ended])).toBe('2025-07-01');
  });

  it('refuses an early end that is not earlier, before the begin, or of a period not approved', () => {
    expect(codes(endRatePeriodEarly(approved, '2026-01-28').violations)).toEqual(['rate-end-not-earlier']);
    expect(codes(endRatePeriodEarly(approved, '2025-01-28').violations)).toEqual(['rate-end-before-begin']);
    expect(codes(endRatePeriodEarly({ ...approved, status: 'review' }, '2025-06-30').violations)).toEqual([
      'rate-not-approved',
    ]);
  });

  it('begins a new period after the last one, or on the agreement start', () => {
    expect(nextRateBegin('2025-01-29', [])).toBe('2025-01-29');
    expect(nextRateBegin(null, [])).toBeNull();
    expect(nextRateBegin('2025-01-29', [approved])).toBe('2026-01-29');
    expect(nextRateBegin('2025-01-29', [{ ...approved, status: 'denied' }])).toBe('2025-01-29');
  });
});

describe('suspensions and the placement overlap (GAP4-4, GAP4-7…4-9, GAP4-33, Q11)', () => {
  const agreement = { status: 'approved' as const, startOn: '2025-01-29', endOn: '2034-03-01' };

  it('starts a system suspension 30 days after the removal', () => {
    expect(autoSuspensionStart('2025-08-04')).toBe('2025-09-03');
    expect(autoSuspensionStart('2025-08-04', { autoSuspendAfterDays: 0 })).toBe('2025-08-04');
  });

  it('keeps the end on or after the start and the placement exit', () => {
    expect(
      validateSuspension({ fromOn: '2025-08-04', toOn: '2025-10-06', placementExitOn: '2025-10-06' }),
    ).toEqual([]);
    expect(validateSuspension({ fromOn: '2025-08-04', toOn: null })).toEqual([]);
    expect(codes(validateSuspension({ fromOn: '2025-08-04', toOn: '2025-08-03' }))).toEqual([
      'suspension-end-before-start',
    ]);
    expect(
      codes(validateSuspension({ fromOn: '2025-08-04', toOn: '2025-10-05', placementExitOn: '2025-10-06' })),
    ).toEqual(['suspension-end-before-exit']);
  });

  it('suspends only on approved dates', () => {
    const s = [{ approvedFromOn: '2025-08-04', approvedToOn: '2025-10-06' }];
    expect(suspendedOn('2025-08-04', s)).toBe(true);
    expect(suspendedOn('2025-10-06', s)).toBe(true);
    expect(suspendedOn('2025-10-07', s)).toBe(false);
    expect(suspendedOn('2025-08-04', [{ approvedFromOn: null, approvedToOn: null }])).toBe(false);
  });

  it('refuses a placement inside the agreement until an approved suspension covers its start', () => {
    // The system suspension from removal + 30 days does not cover a placement on the removal date.
    const auto = { approvedFromOn: '2025-09-03', approvedToOn: null };
    expect(placementOverlapsSubsidy('2025-08-04', agreement, [auto])).toBe(true);
    // The worker's edit to 08/04 waits for the supervisor: the requested start does not count (Q11).
    const pendingEdit = { ...auto, fromOn: '2025-08-04', status: 'review' };
    expect(placementOverlapsSubsidy('2025-08-04', agreement, [pendingEdit])).toBe(true);
    // Approved: the placement goes through.
    expect(
      placementOverlapsSubsidy('2025-08-04', agreement, [
        { approvedFromOn: '2025-08-04', approvedToOn: null },
      ]),
    ).toBe(false);
  });

  it('does not block outside the agreement, or for an agreement not approved', () => {
    expect(placementOverlapsSubsidy('2025-01-28', agreement, [])).toBe(false);
    expect(placementOverlapsSubsidy('2034-03-02', agreement, [])).toBe(false);
    expect(placementOverlapsSubsidy('2035-01-01', { ...agreement, extendedTo: '2037-02-28' }, [])).toBe(true);
    expect(placementOverlapsSubsidy('2025-08-04', { ...agreement, status: 'review' }, [])).toBe(false);
    expect(placementOverlapsSubsidy('2025-08-04', { ...agreement, startOn: null }, [])).toBe(false);
  });
});

describe('decision table readers', () => {
  const defs = {
    decide: async (_tx: Tx, key: string, facts: Readonly<Record<string, string | number | boolean | null>>) =>
      evaluate(
        PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!,
        facts,
      ),
  };
  const tx = {} as Tx;

  it('reads the product parameters as the defaults', async () => {
    expect(await readSubsidyParameters(defs, tx)).toEqual(SUBSIDY_PARAMETER_DEFAULTS);
  });

  it('refuses a parameter table missing a setting', async () => {
    const broken = {
      decide: async () => ({ tableKey: 'x', tableVersion: 1, matchedRuleIds: [], outputs: [] }),
    };
    await expect(readSubsidyParameters(broken, tx)).rejects.toThrow(
      /is missing from finance.subsidy-parameters/,
    );
  });

  it('reads the cap rule and the agreement types', async () => {
    expect(await readRateCapRule(defs, tx, 'guardianship')).toMatchObject({
      aboveCap: 'refuse',
      capSource: 'last-placement-board-rate',
      tableVersion: 1,
    });
    expect((await readRateCapRule(defs, tx, 'adoption')).aboveCap).toBe('state-office-approval');
    expect(await readAgreementType(defs, tx, 'state-adoption')).toEqual({
      program: 'adoption',
      titleIvE: false,
      paysMonthly: true,
    });
  });
});
