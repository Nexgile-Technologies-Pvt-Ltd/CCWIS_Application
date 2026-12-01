import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

/** Increment 278: suspension decisions and the placement overlap guard row. */
describe('increment 278 suspensions', () => {
  it('lets the case supervisor deny a change of an approved suspension back to approved', () => {
    const w = PRODUCT_DEFAULTS.workflows.find((x) => x.key === 'finance.subsidy-suspension')!;
    expect(w.transitions.find((t) => t.action === 'deny-change')).toMatchObject({
      from: ['review'],
      to: 'approved',
      roles: ['casework.case.approve'],
    });
    expect(w.transitions.find((t) => t.action === 'submit')?.guards).toEqual(['dates-valid', 'not-ended']);
  });

  it('names the placement overlap guard row subsidy-overlap (GAP4-4, GAP4-42)', () => {
    const t = PRODUCT_DEFAULTS.rules.find((x) => x.key === 'casework.placement-date-guards')!;
    expect(t.version).toBe(2);
    expect(t.rules.map((r) => r.id)).toEqual(['exit-before-agreement', 'subsidy-overlap', 'other']);
  });
});
