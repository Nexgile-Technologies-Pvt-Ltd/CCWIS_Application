import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;

/** Increment 276 (GAP2-4, GAP3-7, GAP3-18…3-20, GAP4-23): guardianship activation as data. */
describe('increment 276 guardianship activation defaults', () => {
  it('the first approved rate activates: guardianship assistance opens, out of home ends', () => {
    const table = rule('casework.guardianship-activation');
    expect(evaluate(table, { trigger: 'first-rate-approved' }).outputs[0]).toEqual({
      activate: true,
      programArea: 'guardianship-assistance',
      subProgramArea: '',
      endProgramArea: 'out-of-home',
      endReason: 'moved-program',
    });
    expect(evaluate(table, { trigger: 'anything-else' }).outputs[0]!['activate']).toBe(false);
  });

  it('the program area exists, is system-only, and the label puts it before out of home', () => {
    const areas = PRODUCT_DEFAULTS.codeTables.find((c) => c.key === 'program-area')!.values;
    expect(areas.find((v) => v.key === 'guardianship-assistance')?.label).toBe('Guardianship assistance');
    const reasons = PRODUCT_DEFAULTS.codeTables.find((c) => c.key === 'program-end-reason')!.values;
    expect(reasons.map((v) => v.key)).toContain('moved-program');
    const entry = rule('person.program-area-entry');
    expect(evaluate(entry, { programArea: 'guardianship-assistance' }).outputs[0]!['manual']).toBe(false);
    const label = rule('casework.case-program-label');
    const gap = evaluate(label, { programArea: 'guardianship-assistance' }).outputs[0]!;
    const ooh = evaluate(label, { programArea: 'out-of-home' }).outputs[0]!;
    expect([gap['include'], ooh['include']]).toEqual([true, true]);
    expect(Number(gap['order'])).toBeLessThan(Number(ooh['order']));
    expect(evaluate(label, { programArea: 'auxiliary-services' }).outputs[0]!['include']).toBe(false);
  });
});
