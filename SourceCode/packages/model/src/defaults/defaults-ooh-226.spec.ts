import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const table = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key)!;
const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;

/** Increment 226: removal types, the start date checklist, rate categories, safety recommendations. */
describe('increment 226 removal and placement defaults', () => {
  it('Q-3: the removal types are Judicial determination (first, the default), Voluntary placement and Safe haven', () => {
    const manner = table('removal-manner').values;
    expect(manner.map((v) => [v.key, v.label, v.federalMapping?.['afcars']])).toEqual([
      ['court-ordered', 'Judicial determination', 'court-ordered'],
      ['voluntary', 'Voluntary placement', 'voluntary'],
      ['safe-haven', 'Safe haven', 'not-yet-determined'],
    ]);
    expect(manner.map((v) => v.label)).not.toContain('Emergency');
  });

  it('Q-2: every start date checklist item blocks Send for approval', () => {
    const checklist = rule('casework.removal-start-checklist');
    // v3 (increment 242) keeps every item blocking and takes the B4 wording (defaults-ooh-242.spec.ts).
    expect(checklist.version).toBeGreaterThanOrEqual(2);
    const out = (check: string) => evaluate(checklist, { check }).outputs[0];
    expect(
      ['legal-custody', 'birth-date', 'under-18', 'citizenship'].map((c) => out(c)?.['blocking']),
    ).toEqual([true, true, true, true]);
  });

  it('Q-4: every placement structure but a trial home visit has a rate category per day or per month', () => {
    const rates = rule('casework.placement-rate-category');
    for (const { key } of table('placement-structure').values) {
      const out = evaluate(rates, { structure: key }).outputs[0] ?? {};
      if (key === 'trial-home-visit') expect(out['category']).toBe('');
      else {
        expect(out['category'], key).not.toBe('');
        expect(['day', 'month']).toContain(out['period']);
      }
    }
    expect(evaluate(rates, { structure: 'regular-foster-care' }).outputs[0]).toEqual({
      category: 'family-foster-care',
      label: 'Family foster care',
      period: 'day',
    });
    expect(evaluate(rates, { structure: 'not-a-structure' }).outputs[0]?.['category']).toBe('');
  });

  it('OOH-D-8: only an unsafe result meets the removal prerequisite; every safety decision has a label', () => {
    const meaning = (result: string) =>
      evaluate(rule('casework.safety-recommendation'), { result }).outputs[0];
    expect(meaning('unsafe')).toEqual({ recommendation: 'unsafe', label: 'Unsafe', unsafe: true });
    for (const { key } of table('safe-c-decision').values) {
      expect(meaning(key)?.['label'], key).not.toBe('');
      expect(meaning(key)?.['unsafe']).toBe(key === 'unsafe');
    }
    expect(meaning('high')).toEqual({ recommendation: '', label: '', unsafe: false });
  });
});
