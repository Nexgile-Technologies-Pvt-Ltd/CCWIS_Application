import { describe, expect, it } from 'vitest';
import { nextMonth, nextPayableMonth } from './subsidy-payment-history.js';
import { SUBSIDY_PARAMETER_DEFAULTS } from './subsidy-rates.js';
import { type RunRatePeriod, subsidyFundingSource, subsidyMonthLines } from './subsidy-run.js';

/** Increment 273: the subsidy run calculator (Q9, Q11, Q8). Synthetic amounts only. */
const P = SUBSIDY_PARAMETER_DEFAULTS;
// $550.00 a month: daily rate 55000 × 12 / 365 = 1808.22 → 1808 cents.
const DAILY_550 = 1808;
const agreement = { startOn: '2025-01-29', endOn: '2034-03-01', endedOn: null };
const period = (over: Partial<RunRatePeriod> = {}): RunRatePeriod => ({
  id: 'SYN-RP-1',
  providerRefId: 'SYN-PROV-1',
  beginOn: '2025-01-29',
  approvedEndOn: '2026-01-28',
  monthlyCents: 55000,
  ...over,
});
const lines = (month: string, over: Partial<Parameters<typeof subsidyMonthLines>[0]> = {}) =>
  subsidyMonthLines({ month, agreement, periods: [period()], suspensions: [], ...over }, P);
const total = (ls: readonly { amountCents: number }[]) => ls.reduce((n, l) => n + l.amountCents, 0);

describe('subsidyMonthLines (increment 273)', () => {
  it('pays the monthly amount for a whole month, whatever its length', () => {
    for (const m of ['2025-02', '2025-03', '2025-04']) {
      const ls = lines(m);
      expect(ls).toHaveLength(1);
      expect(ls[0]).toMatchObject({
        amountCents: 55000,
        days: expect.any(Number),
        dailyRateCents: DAILY_550,
      });
    }
    expect(lines('2025-02')[0]).toMatchObject({
      serviceFrom: '2025-02-01',
      serviceTo: '2025-02-28',
      days: 28,
    });
  });

  it('pays daily rate × days for the partial first month (Q9: monthly × 12 / 365)', () => {
    const [l] = lines('2025-01');
    expect(l).toMatchObject({ serviceFrom: '2025-01-29', serviceTo: '2025-01-31', days: 3 });
    expect(l!.amountCents).toBe(3 * DAILY_550);
  });

  it('pays nothing before the start, for a period never approved, or with no periods', () => {
    expect(lines('2024-12')).toEqual([]);
    expect(lines('2025-03', { periods: [period({ approvedEndOn: null })] })).toEqual([]);
    expect(lines('2025-03', { periods: [] })).toEqual([]);
    expect(lines('2025-03', { agreement: { ...agreement, startOn: null } })).toEqual([]);
  });

  it('does not pay approved suspended days; a suspension waiting for approval does not count (Q11)', () => {
    const approved = [{ approvedFromOn: '2025-09-03', approvedToOn: null }];
    const [l] = lines('2025-09', { suspensions: approved });
    expect(l).toMatchObject({ serviceFrom: '2025-09-01', serviceTo: '2025-09-02', days: 2 });
    expect(l!.amountCents).toBe(2 * DAILY_550);
    expect(lines('2025-10', { suspensions: approved })).toEqual([]);
    // Suspended in the middle of the month: the days around it are paid.
    const middle = [{ approvedFromOn: '2025-05-10', approvedToOn: '2025-05-19' }];
    expect(lines('2025-05', { suspensions: middle })[0]).toMatchObject({
      days: 21,
      amountCents: 21 * DAILY_550,
    });
    const pending = [{ approvedFromOn: null, approvedToOn: null }];
    expect(lines('2025-09', { suspensions: pending })[0]!.amountCents).toBe(55000);
  });

  it('pays each rate by its days when the rate changes mid-month', () => {
    const periods = [
      period(),
      period({ id: 'SYN-RP-2', beginOn: '2026-01-29', approvedEndOn: '2027-01-28', monthlyCents: 60000 }),
    ];
    const ls = lines('2026-01', { periods });
    expect(ls.map((l) => [l.ratePeriodId, l.days])).toEqual([
      ['SYN-RP-1', 28],
      ['SYN-RP-2', 3],
    ]);
    // 60000 × 12 / 365 = 1972.60 → 1973.
    expect(ls.map((l) => l.amountCents)).toEqual([28 * DAILY_550, 3 * 1973]);
    expect(lines('2026-02', { periods })[0]).toMatchObject({ ratePeriodId: 'SYN-RP-2', amountCents: 60000 });
  });

  it('pays the monthly amount when a period is renewed mid-month at the same amount', () => {
    const periods = [
      period(),
      period({ id: 'SYN-RP-2', beginOn: '2026-01-29', approvedEndOn: '2027-01-28' }),
    ];
    const ls = lines('2026-01', { periods });
    expect(ls.map((l) => l.amountCents)).toEqual([28 * DAILY_550, 55000 - 28 * DAILY_550]);
    expect(total(ls)).toBe(55000);
    // The renewal approved after the first run: the second run pays only what is left (idempotent).
    const later = lines('2026-01', {
      periods,
      paid: [{ ratePeriodId: 'SYN-RP-1', amountCents: 28 * DAILY_550 }],
    });
    expect(later.map((l) => [l.ratePeriodId, l.amountCents])).toEqual([['SYN-RP-2', 55000 - 28 * DAILY_550]]);
    expect(
      lines('2026-01', {
        periods,
        paid: [
          { ratePeriodId: 'SYN-RP-1', amountCents: 50624 },
          { ratePeriodId: 'SYN-RP-2', amountCents: 4376 },
        ],
      }),
    ).toEqual([]);
  });

  it('pays the monthly amount when the month split between two periods is shorter than 365 / 12 days', () => {
    // A switch of payee (279) on the 15th of a 30-day month and in February: still one monthly amount.
    for (const [month, end] of [
      ['2026-04', '2026-04-15'],
      ['2026-02', '2026-02-14'],
    ] as const) {
      const periods = [
        period({ approvedEndOn: end }),
        period({
          id: 'SYN-RP-2',
          providerRefId: 'SYN-PROV-2',
          beginOn: end.slice(0, 8) + String(Number(end.slice(8)) + 1).padStart(2, '0'),
          approvedEndOn: '2027-01-31',
        }),
      ];
      const ls = lines(month, { periods });
      expect(ls.map((l) => l.providerRefId)).toEqual(['SYN-PROV-1', 'SYN-PROV-2']);
      expect(ls[0]!.amountCents).toBe(ls[0]!.days * DAILY_550);
      expect(total(ls)).toBe(55000);
    }
  });

  it('pays a month once per rate period', () => {
    expect(lines('2025-03', { paid: [{ ratePeriodId: 'SYN-RP-1', amountCents: 55000 }] })).toEqual([]);
  });

  it('handles a leap-year February', () => {
    const leap = period({ beginOn: '2028-01-01', approvedEndOn: '2028-12-30' });
    const a = { ...agreement, startOn: '2028-01-01' };
    expect(lines('2028-02', { agreement: a, periods: [leap] })[0]).toMatchObject({
      days: 29,
      amountCents: 55000,
    });
    const mid = { ...a, startOn: '2028-02-15' };
    expect(
      lines('2028-02', { agreement: mid, periods: [{ ...leap, beginOn: '2028-02-15' }] })[0],
    ).toMatchObject({ days: 15, amountCents: 15 * DAILY_550 });
  });

  it('stops at the agreement end (the birthday at the end age) and when the agreement was ended', () => {
    const p = period({ beginOn: '2033-06-01', approvedEndOn: '2034-05-31' });
    expect(lines('2034-03', { periods: [p] })[0]).toMatchObject({ days: 1, amountCents: DAILY_550 });
    expect(lines('2034-04', { periods: [p] })).toEqual([]);
    const ended = { ...agreement, endedOn: '2025-06-10' };
    expect(lines('2025-06', { agreement: ended })[0]).toMatchObject({
      days: 10,
      amountCents: 10 * DAILY_550,
    });
    expect(lines('2025-07', { agreement: ended })).toEqual([]);
  });

  it('pays an early end only once approved: the approved end is the one in force', () => {
    // End early to 2025-06-15 sent for review: approved_end_on still holds 2026-01-28.
    expect(lines('2025-07')[0]!.amountCents).toBe(55000);
    const approvedEarly = period({ approvedEndOn: '2025-06-15' });
    expect(lines('2025-06', { periods: [approvedEarly] })[0]).toMatchObject({ days: 15 });
    expect(lines('2025-07', { periods: [approvedEarly] })).toEqual([]);
  });

  it('pays every month by days when the agency turns partial-months-only off', () => {
    const ls = subsidyMonthLines(
      { month: '2025-03', agreement, periods: [period()], suspensions: [] },
      { ...P, partialMonthsOnly: false },
    );
    expect(ls[0]!.amountCents).toBe(31 * DAILY_550);
  });
});

describe('subsidyFundingSource (Q8)', () => {
  it('is Title IV-E only for a IV-E type with an approved eligible determination', () => {
    expect(subsidyFundingSource(true, true)).toBe('title-iv-e');
    expect(subsidyFundingSource(true, false)).toBe('state');
    expect(subsidyFundingSource(false, true)).toBe('state');
  });
});

describe('nextPayableMonth (the case rail)', () => {
  const input = {
    fromMonth: '2025-01',
    agreement,
    periods: [period()],
    suspensions: [],
    paid: [] as { ratePeriodId: string; amountCents: number; periodMonth: string }[],
  };
  it('is the first month with something left to pay', () => {
    expect(nextMonth('2025-12')).toBe('2026-01');
    expect(nextPayableMonth(input, P)).toBe('2025-01');
    const paidJan = [{ ratePeriodId: 'SYN-RP-1', amountCents: 5424, periodMonth: '2025-01-01' }];
    expect(nextPayableMonth({ ...input, paid: paidJan }, P)).toBe('2025-02');
    expect(
      nextPayableMonth(
        {
          ...input,
          fromMonth: '2025-09',
          suspensions: [{ approvedFromOn: '2025-09-01', approvedToOn: '2025-11-30' }],
        },
        P,
      ),
    ).toBe('2025-12');
  });
  it('is null when no approved period is left', () => {
    expect(nextPayableMonth({ ...input, fromMonth: '2026-02' }, P)).toBeNull();
    expect(nextPayableMonth({ ...input, periods: [] }, P)).toBeNull();
  });
});
