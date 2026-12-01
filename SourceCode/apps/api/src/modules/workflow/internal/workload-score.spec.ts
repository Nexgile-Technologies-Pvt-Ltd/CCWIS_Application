import { CASELOAD_STANDARDS, WORKLOAD_WEIGHTS } from '@ccwis/model';
import { describe, expect, it } from 'vitest';
import { dueState, standardOf, standardStatus, weightOf, type WorkloadConfig } from './workload-score.js';

const neutral: WorkloadConfig = {
  weights: WORKLOAD_WEIGHTS,
  standards: CASELOAD_STANDARDS,
  dueSoonDays: 3,
  nearPercent: 90,
};
const agency: WorkloadConfig = {
  ...neutral,
  weights: {
    ...WORKLOAD_WEIGHTS,
    rules: [
      { id: 'ir', when: [{ eq: 'investigation' }, { eq: 'ir' }], then: { weight: 2 } },
      { id: 'placement', when: [{ eq: 'placement' }, { any: true }], then: { weight: 0.5 } },
      ...WORKLOAD_WEIGHTS.rules,
    ],
  },
  standards: {
    ...CASELOAD_STANDARDS,
    rules: [
      { id: 'cw', when: [{ eq: 'caseworker' }], then: { standard: 12 } },
      { id: 'sup', when: [{ eq: 'casesup' }], then: { standard: 4 } },
      ...CASELOAD_STANDARDS.rules,
    ],
  },
};

describe('workload arithmetic (increment 165)', () => {
  it('the product default weighs every item 1 and sets no standard (Q80)', () => {
    expect(weightOf(neutral, 'investigation', 'ir')).toBe(1);
    expect(weightOf(neutral, 'placement', 'foster-family')).toBe(1);
    expect(standardOf(neutral, ['caseworker'])).toBeNull();
    expect(standardStatus(40, null, 90)).toBe('no-standard');
  });

  it('agency weights and standards come from the tables', () => {
    expect(weightOf(agency, 'investigation', 'ir')).toBe(2);
    expect(weightOf(agency, 'investigation', 'ar')).toBe(1);
    expect(weightOf(agency, 'placement', null)).toBe(0.5);
    // Several roles: the lowest standard any of them sets.
    expect(standardOf(agency, ['caseworker', 'casesup'])).toBe(4);
    expect(standardOf(agency, ['intake'])).toBeNull();
  });

  it('refuses a negative or non-numeric weight', () => {
    const bad = {
      ...neutral,
      weights: {
        ...WORKLOAD_WEIGHTS,
        rules: [{ id: 'x', when: [{ any: true }, { any: true }], then: { weight: -1 } }],
      },
    } as WorkloadConfig;
    expect(() => weightOf(bad, 'intake', 'cps')).toThrow(/invalid weight/);
  });

  it('reads the score against the standard', () => {
    expect(standardStatus(10, 12, 90)).toBe('within');
    expect(standardStatus(11, 12, 90)).toBe('near');
    expect(standardStatus(12, 12, 90)).toBe('near');
    expect(standardStatus(12.5, 12, 90)).toBe('over');
  });

  it('reads a due date against now', () => {
    const now = new Date('2026-11-01T12:00:00Z');
    expect(dueState(new Date('2026-11-01T11:00:00Z'), now, 3)).toBe('overdue');
    expect(dueState(new Date('2026-11-03T12:00:00Z'), now, 3)).toBe('due-soon');
    expect(dueState(new Date('2026-11-05T12:00:00Z'), now, 3)).toBe('later');
  });
});
