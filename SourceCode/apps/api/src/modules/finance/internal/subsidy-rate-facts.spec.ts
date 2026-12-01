import { describe, expect, it } from 'vitest';
import {
  addBlockedReason,
  isEndEarly,
  type RatePeriodFact,
  rateDefaults,
  rateRail,
  rateStepStatus,
} from './subsidy-rate-facts.js';
import { SUBSIDY_PARAMETER_DEFAULTS as P } from './subsidy-rates.js';

const period = (o: Partial<RatePeriodFact> & Pick<RatePeriodFact, 'id' | 'status'>): RatePeriodFact => ({
  beginOn: '2025-01-29',
  endOn: '2026-01-28',
  approvedEndOn: null,
  monthlyCents: 55_000,
  approvalOn: null,
  ...o,
});
const approved = (o: Partial<RatePeriodFact> = {}) =>
  period({ id: 'SYN-1', status: 'approved', approvedEndOn: '2026-01-28', approvalOn: '2025-02-01', ...o });

/** Increment 275 (GAP3-10…3-21, ADP3-35…3-42): the rate step's facts. */
describe('subsidy rate facts (increment 275)', () => {
  it('defaults the first period to the agreement start and 1 year − 1 day (GAP3-11, ADP3-36)', () => {
    expect(
      rateDefaults(
        { today: '2025-12-08', agreementStartOn: '2025-01-29', agreementEndOn: '2034-03-01', periods: [] },
        P,
      ),
    ).toEqual({ transactionOn: '2025-12-08', beginOn: '2025-01-29', endOn: '2026-01-28' });
    expect(
      rateDefaults(
        { today: '2025-12-08', agreementStartOn: '2025-11-03', agreementEndOn: '2032-09-14', periods: [] },
        P,
      ),
    ).toMatchObject({ beginOn: '2025-11-03', endOn: '2026-11-02' });
  });

  it('defaults the next period to the day after the previous one, never past the agreement end', () => {
    const d = rateDefaults(
      {
        today: '2026-01-02',
        agreementStartOn: '2025-01-29',
        agreementEndOn: '2026-06-30',
        periods: [approved()],
      },
      P,
    );
    expect(d).toMatchObject({ beginOn: '2026-01-29', endOn: '2026-06-30' });
  });

  it('has no defaults once the periods reach the agreement end', () => {
    expect(
      rateDefaults(
        {
          today: '2026-01-02',
          agreementStartOn: '2025-01-29',
          agreementEndOn: '2026-01-28',
          periods: [approved()],
        },
        P,
      ),
    ).toBeNull();
  });

  it('disables +Add while a period is incomplete or waiting (ADP3-37, ADP3-38)', () => {
    const d = { transactionOn: '2026-01-01', beginOn: '2026-01-29', endOn: '2027-01-28' };
    expect(addBlockedReason([approved()], d)).toBeNull();
    expect(addBlockedReason([period({ id: 'SYN-2', status: 'incomplete' })], d)).toMatch(/finish it/);
    expect(addBlockedReason([period({ id: 'SYN-2', status: 'review' })], d)).toMatch(/waiting for approval/);
    expect(addBlockedReason([approved()], null)).toMatch(/end date/);
  });

  it('gives the guardianship step its status: approved once a period was approved', () => {
    expect(rateStepStatus([])).toBe('not-started');
    expect(rateStepStatus([period({ id: 'a', status: 'incomplete' })])).toBe('in-progress');
    expect(rateStepStatus([period({ id: 'a', status: 'review' })])).toBe('review');
    expect(rateStepStatus([period({ id: 'a', status: 'denied' })])).toBe('returned');
    expect(rateStepStatus([approved(), period({ id: 'b', status: 'review', beginOn: '2026-01-29' })])).toBe(
      'approved',
    );
    // An approved period sent back with an earlier end still pays: the step stays approved.
    expect(rateStepStatus([approved({ status: 'review', endOn: '2025-06-30' })])).toBe('approved');
  });

  it('tells an early end from a new period', () => {
    expect(isEndEarly({ status: 'review', approvalOn: '2025-02-01' })).toBe(true);
    expect(isEndEarly({ status: 'review', approvalOn: null })).toBe(false);
    expect(isEndEarly({ status: 'approved', approvalOn: '2025-02-01' })).toBe(false);
  });

  it('shows the current rate, its daily rate (Q9), days left and the next renewal', () => {
    const rail = rateRail({ today: '2025-12-29', agreementEndOn: '2034-03-01', periods: [approved()] }, P);
    // 550.00 × 12 / 365 = 18.0821… → 18.08
    expect(rail.current).toEqual({
      monthlyCents: 55_000,
      dailyCents: 1808,
      beginOn: '2025-01-29',
      endOn: '2026-01-28',
      daysLeft: 31,
    });
    expect(rail.nextPeriodBy).toBe('2026-01-29');
    expect(rail.pending).toBeNull();
  });

  it('pays the approved end while an early end waits, and a pending renewal hides the renewal date', () => {
    const early = approved({
      status: 'review',
      endOn: '2025-06-30',
      submittedAt: new Date('2025-06-01T15:00:00Z'),
    });
    const rail = rateRail({ today: '2025-12-29', agreementEndOn: '2034-03-01', periods: [early] }, P);
    expect(rail.current?.endOn).toBe('2026-01-28');
    expect(rail.pending).toMatchObject({
      endEarly: true,
      endOn: '2025-06-30',
      submittedAt: '2025-06-01T15:00:00.000Z',
    });
    expect(rail.nextPeriodBy).toBe('2026-01-29');
    const renewing = rateRail(
      {
        today: '2025-12-29',
        agreementEndOn: '2034-03-01',
        periods: [
          approved(),
          period({ id: 'SYN-2', status: 'incomplete', beginOn: '2026-01-29', endOn: '2027-01-28' }),
        ],
      },
      P,
    );
    expect(renewing.nextPeriodBy).toBeNull();
    expect(renewing.pending).toMatchObject({ id: 'SYN-2', endEarly: false });
  });

  it('has no current rate before approval or after the approved end', () => {
    expect(
      rateRail(
        { today: '2025-12-29', agreementEndOn: null, periods: [period({ id: 'a', status: 'review' })] },
        P,
      ).current,
    ).toBeNull();
    expect(
      rateRail({ today: '2026-02-01', agreementEndOn: null, periods: [approved()] }, P).current,
    ).toBeNull();
  });
});
