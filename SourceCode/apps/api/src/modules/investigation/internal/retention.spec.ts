import { describe, expect, it } from 'vitest';
import { plusYears, retentionByMaltreator } from './retention.js';
import { visibleRoles } from './allegation-appeal-view.js';

describe('retention per maltreator (increment 172, CJAMS SuperUserExpungement TC002)', () => {
  it('keeps each allegation as long as its maltreator’s most serious finding requires', () => {
    const dates = retentionByMaltreator('2026-03-15', [
      { allegationId: 'a1', maltreator: 'm1', years: 2 },
      { allegationId: 'a2', maltreator: 'm1', years: 2 },
      { allegationId: 'a3', maltreator: 'm2', years: 2 },
      { allegationId: 'a4', maltreator: 'm2', years: 25 },
    ]);
    expect(Object.fromEntries(dates.byAllegation)).toEqual({
      a1: '2028-03-15',
      a2: '2028-03-15',
      a3: '2051-03-15',
      a4: '2051-03-15',
    });
    expect(dates).toMatchObject({ caseDate: '2051-03-15', years: 25 });
  });

  it('has no case date when nothing is left to retain', () => {
    expect(retentionByMaltreator('2026-03-15', []).caseDate).toBeNull();
    expect(plusYears('2026-01-31', 5)).toBe('2031-01-31');
  });

  it('leaves the maltreator role off a person with no allegation the viewer can see', () => {
    const maltreators = new Map([
      ['a1', 'm1'],
      ['a2', 'm2'],
    ]);
    expect(visibleRoles('m1', ['alleged-maltreator'], maltreators, new Set(['a1']))).toEqual([]);
    expect(visibleRoles('m2', ['alleged-maltreator'], maltreators, new Set(['a1']))).toEqual([
      'alleged-maltreator',
    ]);
    expect(visibleRoles('m1', ['household-member'], maltreators, new Set(['a1']))).toEqual([
      'household-member',
    ]);
  });
});
