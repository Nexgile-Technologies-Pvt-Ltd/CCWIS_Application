import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;

/** Increment 284 (ADP4-35…4-39; GAP2-2, GAP4-23): the adoption case tabs and the notices window. */
describe('increment 284 adoption case and workspace defaults', () => {
  it('gives the adoption case the video tabs: Agreement documents, Payments, Court and the casework tabs', () => {
    const config = rule('casework.case-config');
    expect(config.version).toBe(23);
    const tabs = String(evaluate(config, { caseType: 'adoption' }).outputs[0]?.['tabs']).split(',');
    expect(tabs).toEqual(
      expect.arrayContaining([
        'relationships',
        'contacts',
        'assessments',
        'services',
        'agreement-documents',
        'payments',
        'court',
        'signatures',
      ]),
    );
    // Increment 285 (ADR-014): no retired Assistance tab.
    expect(tabs).not.toContain('assistance');
  });

  it('looks 30 days ahead for the Workspace notices (notice-days)', () => {
    const t = rule('finance.subsidy-parameters');
    expect(t.version).toBe(2);
    expect(evaluate(t, { setting: 'notice-days' }).outputs[0]?.['value']).toBe(30);
  });
});
