import { CHILD_CARE_AGE_BAND, CHILD_CARE_RATE, CHILD_CARE_REGION, CHILD_CARE_UNIT } from '@ccwis/model';
import { describe, expect, it } from 'vitest';
import { ageInMonths, childCareAmount, type ChildCareInput, monthsCovered } from './child-care.js';

const T = {
  ageBand: CHILD_CARE_AGE_BAND,
  rate: CHILD_CARE_RATE,
  region: CHILD_CARE_REGION,
  unit: CHILD_CARE_UNIT,
};
const base: ChildCareInput = {
  ageMonths: 40,
  providerType: 'licensed-center',
  region: 'syn-statewide',
  unit: 'full-day',
  quantity: 20,
  fromOn: '2026-09-01',
  toOn: '2026-09-30',
};

describe('child-care calculator (increment 160, SYN placeholder rates)', () => {
  it('full days at the preschool center rate', () => {
    const r = childCareAmount(base, T);
    expect(r.band).toBe('preschool');
    expect(r.unitRateCents).toBe(4_200);
    expect(r.amountCents).toBe(84_000);
    expect(r.ruleRefs).toEqual(
      expect.arrayContaining(['finance.child-care-rate@v1', 'finance.child-care-unit@v1']),
    );
    expect(r.trace.at(-1)).toMatchObject({ label: 'Authorised amount', value: '$840.00' });
  });

  it('age band edges: 17 months infant, 18 toddler, 155 school age, 156 refused', () => {
    expect(childCareAmount({ ...base, ageMonths: 17 }, T).band).toBe('infant');
    expect(childCareAmount({ ...base, ageMonths: 18 }, T).band).toBe('toddler');
    expect(childCareAmount({ ...base, ageMonths: 155 }, T).band).toBe('school-age');
    expect(() => childCareAmount({ ...base, ageMonths: 156 }, T)).toThrow(/past the age/);
  });

  it('part days, hours and weeks are fractions or multiples of a full day', () => {
    expect(childCareAmount({ ...base, unit: 'part-day' }, T).unitRateCents).toBe(2_100);
    expect(childCareAmount({ ...base, unit: 'hour', quantity: 45 }, T).amountCents).toBe(45 * 420);
    expect(childCareAmount({ ...base, unit: 'week', quantity: 4 }, T).amountCents).toBe(4 * 21_000);
  });

  it('the metro region pays 115 percent, rounded to the cent', () => {
    const r = childCareAmount(
      { ...base, region: 'syn-metro', providerType: 'licensed-family', unit: 'hour', quantity: 1 },
      T,
    );
    // 3600 × 115% ÷ 10 = 414
    expect(r.unitRateCents).toBe(414);
  });

  it('refuses more units than the months allow and counts partial months', () => {
    expect(() => childCareAmount({ ...base, quantity: 24 }, T)).toThrow(/At most 23/);
    const two = childCareAmount({ ...base, fromOn: '2026-09-20', toOn: '2026-10-05', quantity: 30 }, T);
    expect(two.months).toBe(2);
    expect(two.maxQuantity).toBe(46);
  });

  it('refuses an unknown unit or provider type, reversed dates and no units', () => {
    expect(() => childCareAmount({ ...base, unit: 'month' }, T)).toThrow(/Unknown unit/);
    expect(() => childCareAmount({ ...base, providerType: 'unknown' }, T)).toThrow(/No child-care rate/);
    expect(() => childCareAmount({ ...base, toOn: '2026-08-31' }, T)).toThrow(/end date/);
    expect(() => childCareAmount({ ...base, quantity: 0 }, T)).toThrow(/how many/);
  });

  it('age in months and months covered', () => {
    expect(ageInMonths('2023-05-15', '2026-09-14')).toBe(39);
    expect(ageInMonths('2023-05-15', '2026-09-15')).toBe(40);
    expect(monthsCovered('2026-12-15', '2027-01-10')).toBe(2);
  });
});
