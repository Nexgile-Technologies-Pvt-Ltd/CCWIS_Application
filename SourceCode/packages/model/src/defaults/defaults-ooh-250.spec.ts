import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;

/** Increment 250 (spec part B, B6): provider category and the placement eligibility messages. */
describe('increment 250 provider details defaults', () => {
  it('lists the provider categories (placeholders, Q250-1)', () => {
    const table = PRODUCT_DEFAULTS.codeTables.find((t) => t.key === 'placement-provider-category');
    expect(table?.values.length).toBeGreaterThan(0);
    expect(new Set(table!.values.map((v) => v.key)).size).toBe(table!.values.length);
  });

  it('words the vacancy and kinship messages as B6 gives them', () => {
    const table = rule('casework.placement-eligibility');
    expect(table.version).toBe(2);
    const out = (condition: string) => evaluate(table, { condition }).outputs[0];
    expect(out('no-capacity')).toEqual({
      blocks: true,
      exceptionAllowed: false,
      message:
        'Selected provider "{provider}" doesn\'t have enough vacancy to accommodate the child/children. Please check with the provider resource worker for any additional question',
    });
    expect(out('kinship-child-not-approved')?.['message']).toBe(
      'This is a Kinship Provider, and the child you have selected is not approved to be placed here. Please search again and select a different provider.',
    );
    expect(out('kinship-no-children')?.['message']).toBe(
      'No child records found. Please contact Provider resource worker to assign appropriate children for Kinship specific placement.',
    );
    for (const c of ['kinship-child-not-approved', 'kinship-no-children'])
      expect(out(c)).toMatchObject({ blocks: true, exceptionAllowed: false });
  });
});
