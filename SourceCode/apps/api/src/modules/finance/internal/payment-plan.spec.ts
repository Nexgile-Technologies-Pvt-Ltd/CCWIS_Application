import { describe, expect, it } from 'vitest';
import { addMonths, planTerms } from './payment-plan.js';

describe('payment plan terms (increment 169, FD 14 image 9)', () => {
  it('matches the screenshot: $50.00 at $10.00 a month is 20% for 5 months, 11/01 to 04/01', () => {
    expect(planTerms('monthly-amount', 1_000, 5_000, '2025-11-01')).toEqual({
      percent: 20,
      monthlyCents: 1_000,
      months: 5,
      endOn: '2026-04-01',
    });
    expect(planTerms('percentage', 20, 5_000, '2025-11-01')).toMatchObject({
      monthlyCents: 1_000,
      months: 5,
    });
    expect(planTerms('number-of-months', 5, 5_000, '2025-11-01')).toMatchObject({
      monthlyCents: 1_000,
      percent: 20,
    });
  });

  it('rounds the monthly amount up so the plan never ends short', () => {
    expect(planTerms('number-of-months', 3, 1_000, '2026-01-31')).toEqual({
      percent: 33,
      monthlyCents: 334,
      months: 3,
      endOn: '2026-04-30',
    });
  });

  it('refuses a percentage above 100, an amount above the balance and no balance', () => {
    expect(() => planTerms('percentage', 101, 5_000, '2026-01-01')).toThrow(/at most 100/);
    expect(() => planTerms('monthly-amount', 5_001, 5_000, '2026-01-01')).toThrow(/more than the balance/);
    expect(() => planTerms('monthly-amount', 100, 0, '2026-01-01')).toThrow(/no balance/);
  });

  it('adds months across a year end and to a shorter month', () => {
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28');
    expect(addMonths('2026-01-15', 12)).toBe('2027-01-15');
  });
});
