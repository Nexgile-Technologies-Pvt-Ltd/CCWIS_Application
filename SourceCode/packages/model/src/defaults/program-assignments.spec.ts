import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';
import { PROGRAM_AREA_ENTRY, PROGRAM_SUB_AREAS, REMOVAL_PARENT_PROGRAM } from './program-assignments.js';

const codes = new Map(PRODUCT_DEFAULTS.codeTables.map((t) => [t.key, t.values.map((v) => v.key)]));
const one = (r: ReturnType<typeof evaluate>) => r.outputs[0] ?? {};

describe('increment 234: program assignments after a removal (rules are data)', () => {
  it('ships the new tables in the product defaults', () => {
    const keys = PRODUCT_DEFAULTS.rules.map((t) => t.key);
    expect(keys).toEqual(
      expect.arrayContaining(['person.program-area-entry', 'casework.removal-parent-program']),
    );
  });

  it('Out of Home and guardianship assistance (increment 276) are system-only; every other area can be added by hand', () => {
    const manual = (programArea: string) => one(evaluate(PROGRAM_AREA_ENTRY, { programArea }))['manual'];
    const system = ['out-of-home', 'guardianship-assistance'];
    for (const area of system) expect(manual(area)).toBe(false);
    for (const area of (codes.get('program-area') ?? []).filter((a) => !system.includes(a)))
      expect(manual(area)).toBe(true);
  });

  it('the parents are offered Auxiliary services with its one sub program area', () => {
    const out = one(evaluate(REMOVAL_PARENT_PROGRAM, { event: 'removal-approved' }));
    expect(out).toEqual({
      programArea: 'auxiliary-services',
      subProgramArea: 'parent-guardian-out-of-home',
      memberRoles: 'parent',
    });
    expect(codes.get('program-area')).toContain(out['programArea']);
    expect(codes.get('sub-program-area')).toContain(out['subProgramArea']);
    expect(codes.get('case-member-role')).toContain(out['memberRoles']);
    expect(one(evaluate(PROGRAM_SUB_AREAS, { programArea: 'auxiliary-services' }))).toEqual({
      subAreas: 'parent-guardian-out-of-home',
      disabled: '',
    });
    expect(one(evaluate(REMOVAL_PARENT_PROGRAM, { event: 'other' }))['programArea']).toBe('');
  });

  it('every sub program area the table offers is a code value', () => {
    const subs = codes.get('sub-program-area') ?? [];
    for (const area of codes.get('program-area') ?? []) {
      const offered = String(one(evaluate(PROGRAM_SUB_AREAS, { programArea: area }))['subAreas'] ?? '');
      for (const key of offered.split(',').filter(Boolean)) expect(subs).toContain(key);
    }
  });
});
