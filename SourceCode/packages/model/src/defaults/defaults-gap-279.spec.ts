import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const codes = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key)!;

/** Increment 279: agreement changes (switch the guardian or adoptive parent; extension to 21). */
describe('increment 279 agreement changes', () => {
  it('lists why a guardian or adoptive parent is switched', () => {
    expect(codes('subsidy-switch-reason').values.map((v) => v.key)).toEqual([
      'death',
      'divorce-separation',
      'incapacity',
      'household-change',
      'other',
    ]);
  });

  it('keeps the change kinds and the change-valid guard, decided by the case supervisor', () => {
    expect(codes('subsidy-change-kind').values.map((v) => v.key)).toEqual(['switch-payee', 'extension']);
    const w = PRODUCT_DEFAULTS.workflows.find((x) => x.key === 'finance.subsidy-change')!;
    expect(w.transitions.find((t) => t.action === 'submit')?.guards).toEqual(['change-valid']);
    expect(w.transitions.find((t) => t.action === 'approve')?.approval?.approverRoles).toEqual([
      'casework.case.approve',
    ]);
  });

  it('extends to the day before the 21st birthday at the latest (max-extended-age)', () => {
    const t = PRODUCT_DEFAULTS.rules.find((x) => x.key === 'finance.subsidy-parameters')!;
    const row = t.rules.find((r) => JSON.stringify(r).includes('max-extended-age'));
    expect(JSON.stringify(row)).toContain('21');
  });
});
