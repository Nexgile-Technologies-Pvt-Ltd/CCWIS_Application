import { describe, expect, it } from 'vitest';
import { type GroupPerson, groupOf, QUICK_ACTIVITY_LABELS } from './person-groups';
import { ageOn } from './person-card-age';

const person = (p: Partial<GroupPerson> = {}): GroupPerson => ({
  personId: 'syn-1',
  name: 'SYN Person',
  roles: ['alleged-victim'],
  personRole: 'in-household',
  ...p,
});
const active = new Set(['syn-1']);
const none = new Set<string>();
const COLLATERAL = ['therapist'];

describe('groupOf (increment 213, C-1.2: the intake, where the server has not grouped)', () => {
  it('an open assignment and the in-household role: Active in household', () => {
    expect(groupOf(person(), active, COLLATERAL)).toBe('household');
    expect(groupOf(person({ personRole: null }), active, COLLATERAL)).toBe('household');
  });

  it('an open assignment and the person role Other: Active others', () => {
    expect(groupOf(person({ personRole: 'other' }), active, COLLATERAL)).toBe('others');
  });

  it('no assignment: Inactive (persons added at intake start here)', () => {
    expect(groupOf(person(), none, COLLATERAL)).toBe('inactive');
  });

  it('no assignment and a collateral role: Collateral', () => {
    expect(groupOf(person({ roles: ['therapist'] }), none, COLLATERAL)).toBe('collateral');
  });

  it('an open assignment wins over a collateral role (before 213 the role won)', () => {
    expect(groupOf(person({ roles: ['therapist'] }), active, COLLATERAL)).toBe('household');
  });

  it('every quick person activity has words', () => {
    for (const a of [
      'added',
      'resolved',
      'removed-at-intake',
      'carried',
      'completed',
      'removal-requested',
      'removed',
      'removal-rejected',
    ])
      expect(QUICK_ACTIVITY_LABELS[a]).toBeTruthy();
  });
});

describe('ageOn (increment 213, C-1.3: age at referral)', () => {
  it('counts whole years to the referral date', () => {
    expect(ageOn('2019-03-03', '2026-03-02T15:00:00Z')).toBe(6);
    expect(ageOn('2019-03-03', '2026-03-03T15:00:00Z')).toBe(7);
  });

  it('is unknown without a date of birth', () => {
    expect(ageOn(null, '2026-03-03T15:00:00Z')).toBeNull();
  });
});
