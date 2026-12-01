import { evaluate } from '@ccwis/engine-rules';
import { CAREGIVER_MARITAL_STATUS, PROFILE_RULES } from '@ccwis/model';
import { describe, expect, it } from 'vitest';
import { ageGroupOf, ageInMonths } from './profile-rules.js';

const T = { infantUnderMonths: 12, adultFromYears: 18 };
const rule = (field: string, ageGroup: string, mode = 'add') =>
  // No row: optional, enabled and shown (the API applies the same default).
  evaluate(PROFILE_RULES, { field, ageGroup, mode }).outputs[0] ?? {
    required: false,
    enabled: true,
    shown: true,
  };

describe('person profile rules (increment 149)', () => {
  it('age groups from the date of birth', () => {
    expect(ageInMonths('2026-01-15', '2026-11-14')).toBe(9);
    expect(ageGroupOf('2025-11-02', '2026-11-01', T)).toBe('infant');
    expect(ageGroupOf('2025-11-01', '2026-11-01', T)).toBe('child');
    expect(ageGroupOf('2008-11-02', '2026-11-01', T)).toBe('child');
    expect(ageGroupOf('2008-11-01', '2026-11-01', T)).toBe('adult');
    expect(ageGroupOf(null, '2026-11-01', T)).toBe('unknown');
  });

  it('CJAMS required, disabled and hidden questions (video 1 f0012–f0019, f0087)', () => {
    expect(rule('priorAdoption', 'child')).toMatchObject({ required: true });
    expect(rule('priorAdoption', 'adult')).toMatchObject({ required: false });
    expect(rule('maritalStatus', 'adult')).toMatchObject({ required: true });
    expect(rule('maritalStatus', 'child')).toMatchObject({ required: false });
    expect(rule('birthDate', 'adult')).toMatchObject({ required: false });
    expect(rule('birthDate', 'adult', 'update')).toMatchObject({ required: true });
    expect(rule('sexOffenderChecked', 'child')).toMatchObject({ enabled: false });
    expect(rule('safeHavenBaby', 'infant')).toMatchObject({ enabled: true });
    expect(rule('safeHavenBaby', 'child')).toMatchObject({ enabled: false });
    expect(rule('motherMarried', 'adult')).toMatchObject({ shown: false });
    expect(evaluate(PROFILE_RULES, { field: 'occupation', ageGroup: 'adult', mode: 'add' }).outputs).toEqual(
      [],
    );
  });

  it('the caregiver marital status warning: not recorded or unknown', () => {
    const warn = (maritalStatus: string) =>
      evaluate(CAREGIVER_MARITAL_STATUS, { maritalStatus }).outputs[0]?.['warn'];
    expect(warn('')).toBe(true);
    expect(warn('unknown')).toBe(true);
    expect(warn('single')).toBe(false);
  });
});
