import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

/** Increment 243 (OOH-26, OOH-27): the categories panel and where living arrangements are entered. */
describe('increment 243 placement defaults', () => {
  it('lists the placement categories panel, least restrictive last', () => {
    const table = PRODUCT_DEFAULTS.codeTables.find((t) => t.key === 'placement-category-info');
    const keys = table?.values.map((v) => v.key) ?? [];
    expect(keys).toEqual([
      'kinship-care',
      'resource-home',
      'treatment-foster-care',
      'group-residential',
      'least-restrictive',
    ]);
    expect(table!.values.at(-1)!.label).toMatch(/least restrictive.*home community/);
  });
});
