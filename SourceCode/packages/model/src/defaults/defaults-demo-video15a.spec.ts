import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

/**
 * Demo validation of the "Out of Home Services" videos, first half (OOH-28, OOH-29): the placement
 * structures the walkthrough names exist, each with its federal setting and a rate category.
 */
const table = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key)!;
const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;

describe('demo validation, video 15 part A: placement structures', () => {
  it('offers Agency Foster Home and Emergency Foster Care beside Regular Foster Care', () => {
    const labels = table('placement-structure').values.map((v) => v.label);
    expect(labels).toEqual(
      expect.arrayContaining(['Regular Foster Care', 'Agency Foster Home', 'Emergency Foster Care']),
    );
  });

  it('maps both to a non-relative foster family setting with a daily rate category', () => {
    for (const structure of ['agency-foster-home', 'emergency-foster-care']) {
      expect(evaluate(rule('casework.placement-structure'), { structure }).outputs[0]?.['setting']).toBe(
        'foster-family-non-relative',
      );
      const rate = evaluate(rule('casework.placement-rate-category'), { structure }).outputs[0] ?? {};
      expect(rate['category'], structure).not.toBe('');
      expect(rate['period']).toBe('day');
    }
  });

  it('is released as new product defaults', () => {
    expect(PRODUCT_DEFAULTS.release).toBe('2026.11-increment-289-mobile-field-app');
  });
});
