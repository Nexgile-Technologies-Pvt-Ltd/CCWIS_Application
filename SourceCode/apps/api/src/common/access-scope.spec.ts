import { describe, expect, it } from 'vitest';
import {
  type ActorAccess,
  canOversee,
  type DataScope,
  inScope,
  oversightUnits,
  unitsInScope,
  widerScope,
} from './access-scope.js';

/**
 * Increment 134 (F2): data scope over a synthetic tree
 * state > region > county A (team A1, team A2 > sub-team A2a), county B (team B1).
 */
const units = new Map([
  ['state', { parentId: null, level: 'state' }],
  ['region', { parentId: 'state', level: 'region' }],
  ['countyA', { parentId: 'region', level: 'county' }],
  ['teamA1', { parentId: 'countyA', level: 'unit' }],
  ['teamA2', { parentId: 'countyA', level: 'unit' }],
  ['subA2a', { parentId: 'teamA2', level: 'unit' }],
  ['countyB', { parentId: 'region', level: 'county' }],
  ['teamB1', { parentId: 'countyB', level: 'unit' }],
]);
const access = (scope: DataScope, home: string | null = 'teamA2', anchorLevel = 'county'): ActorAccess => ({
  homeOrgUnitId: home,
  scopes: new Map([['casework.case.approve', scope]]),
  units,
  anchorLevel,
});
const KEY = 'casework.case.approve';

describe('data scope (increment 134)', () => {
  it('agency sees every unit and records without a unit', () => {
    expect(inScope(access('agency'), KEY, 'teamB1')).toBe(true);
    expect(inScope(access('agency'), KEY, null)).toBe(true);
    expect(unitsInScope(access('agency'), KEY)).toBe('all');
  });

  it('unit sees the home team and the units below it (F2-c), not its siblings', () => {
    const a = access('unit');
    expect(inScope(a, KEY, 'teamA2')).toBe(true);
    expect(inScope(a, KEY, 'subA2a')).toBe(true);
    expect(inScope(a, KEY, 'teamA1')).toBe(false);
    expect(inScope(a, KEY, null)).toBe(false);
    expect(unitsInScope(a, KEY)).toEqual(['teamA2', 'subA2a']);
  });

  it('county sees everything under the home area unit (the anchor level)', () => {
    const a = access('county');
    expect(inScope(a, KEY, 'teamA1')).toBe(true);
    expect(inScope(a, KEY, 'subA2a')).toBe(true);
    expect(inScope(a, KEY, 'teamB1')).toBe(false);
    // Another agency's anchor (a circuit) is followed the same way: here the region.
    expect(inScope(access('county', 'teamA2', 'region'), KEY, 'teamB1')).toBe(true);
  });

  it('own, or no home unit, sees nothing beyond assignment', () => {
    expect(inScope(access('own'), KEY, 'teamA2')).toBe(false);
    expect(inScope(access('unit', null), KEY, 'teamA2')).toBe(false);
    expect(unitsInScope(access('own'), KEY)).toEqual([]);
  });

  it('a missing scope is agency, and the system (no access data) is not limited', () => {
    expect(inScope(access('unit'), 'other.permission', 'teamB1')).toBe(true);
    expect(inScope(undefined, KEY, 'teamB1')).toBe(true);
  });

  it('the widest scope across roles wins', () => {
    expect(widerScope(undefined, 'own')).toBe('own');
    expect(widerScope('unit', 'county')).toBe('county');
    expect(widerScope('agency', 'unit')).toBe('agency');
  });

  it('oversight needs the capability and the record in scope', () => {
    const actor = { access: access('unit') };
    expect(canOversee(actor, [KEY], [KEY], 'teamA2')).toBe(true);
    expect(canOversee(actor, [KEY], [KEY], 'teamB1')).toBe(false);
    expect(canOversee(actor, [], [KEY], 'teamA2')).toBe(false);
    expect(oversightUnits(actor, [], [KEY])).toBeNull();
    expect(oversightUnits(actor, [KEY], [KEY])).toEqual(['teamA2', 'subA2a']);
  });
});
