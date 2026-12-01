import { describe, expect, it } from 'vitest';
import { planUpgrade } from './product-defaults.js';

describe('product-default upgrades (ADR-0011)', () => {
  const table = { key: 'cps.case-workflow', version: 1, rules: [{ id: 'ir' }] };

  it('adds an item the tenant does not have yet', () => {
    expect(planUpgrade(null, table)).toBe('apply');
  });

  it('leaves an unchanged item alone, whatever the key order after a jsonb round trip', () => {
    const stored = { rules: [{ id: 'ir' }], version: 1, key: 'cps.case-workflow' };
    expect(planUpgrade({ payload: stored, fromRelease: true }, table)).toBe('unchanged');
  });

  it('applies a changed default over an earlier product release', () => {
    expect(planUpgrade({ payload: table, fromRelease: true }, { ...table, version: 2 })).toBe('apply');
  });

  it("never replaces the agency's own version", () => {
    expect(planUpgrade({ payload: table, fromRelease: false }, { ...table, version: 2 })).toBe(
      'keep-override',
    );
  });
});
