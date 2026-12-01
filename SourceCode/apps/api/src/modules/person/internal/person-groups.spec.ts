import { describe, expect, it } from 'vitest';
import { type GroupFacts, personGroup } from './person-groups.js';

const base: GroupFacts = {
  roles: ['alleged-victim'],
  personRole: 'in-household',
  hasPersonId: true,
  active: false,
  everAssigned: false,
};
const COLLATERAL = ['therapist', 'teacher'];
const group = (p: Partial<GroupFacts>) => personGroup({ ...base, ...p }, COLLATERAL);

describe('personGroup (increment 213, C-1.2)', () => {
  it('active in household: an active assignment and the in-household role', () => {
    expect(group({ active: true, everAssigned: true })).toBe('household');
  });

  it('a person role not recorded counts as in household', () => {
    expect(group({ active: true, everAssigned: true, personRole: null })).toBe('household');
  });

  it('active others: an active assignment, not in the household', () => {
    expect(group({ active: true, everAssigned: true, personRole: 'other' })).toBe('others');
  });

  it('inactive: no active assignment (persons added at intake start here)', () => {
    expect(group({})).toBe('inactive');
    expect(group({ personRole: 'other' })).toBe('inactive');
  });

  it('inactive: a client whose assignment ended, even with a collateral role', () => {
    expect(group({ everAssigned: true })).toBe('inactive');
    expect(group({ everAssigned: true, roles: ['therapist'] })).toBe('inactive');
  });

  it('collateral: a collateral role and no program assignment', () => {
    expect(group({ roles: ['teacher'] })).toBe('collateral');
  });

  it('collateral: no person ID and no program assignment', () => {
    expect(group({ hasPersonId: false })).toBe('collateral');
  });

  it('an active assignment wins over a collateral role (the fix in 213)', () => {
    expect(group({ active: true, everAssigned: true, roles: ['therapist'] })).toBe('household');
  });
});
