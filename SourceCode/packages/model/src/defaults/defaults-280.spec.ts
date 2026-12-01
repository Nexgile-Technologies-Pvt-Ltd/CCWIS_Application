import { missingRequired } from '@ccwis/engine-forms';
import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const rules = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;
const form = (key: string) => PRODUCT_DEFAULTS.forms.filter((f) => f.key === key);

/** Increment 280: the adoption planning page (stepper) and the TPR stops (ADP1-13, ADP1-30…34). */
describe('increment 280 adoption planning defaults', () => {
  it('six stops in the video order, each with what it needs and what completes it', () => {
    const out = evaluate(rules('casework.adoption-stop-order'), { program: 'adoption' }).outputs;
    expect([...out].sort((a, b) => Number(a['order']) - Number(b['order'])).map((o) => o['label'])).toEqual([
      'TPR recommendation',
      'Legal custody',
      'Termination of parental rights',
      'Adoption planning',
      'Adoption subsidy',
      'Break the link',
    ]);
    const by = Object.fromEntries(out.map((o) => [o['stop'], o]));
    expect(by['tpr-recommendation']).toMatchObject({ requires: '', complete: 'recommendation-saved' });
    expect(by['adoption-planning']).toMatchObject({ requires: 'tpr-recommendation' });
    // Increment 282 (stop order v3): break the link also waits for the adoption subsidy.
    expect(by['break-the-link']).toMatchObject({
      requires: 'adoption-planning,adoption-subsidy',
      complete: 'break-approved',
    });
    expect(String(by['legal-custody']!['complete'])).toContain('guardianship-to-agency');
    expect(evaluate(rules('casework.adoption-stop-order'), { program: 'guardianship' }).outputs).toEqual([]);
  });

  it('the TPR recommendation is its own form; the reason is required', () => {
    const [tpr] = form('casework.adoption-tpr-recommendation');
    expect(tpr!.version).toBe(1);
    expect(missingRequired(tpr!, {}).map((m) => m.field)).toEqual(['recommendationReason']);
    const [planning] = form('casework.adoption-planning');
    expect(planning!.version).toBe(3); // increment 281
    expect(planning!.sections.map((s) => s.key)).toEqual(['efforts', 'ties', 'narrative']);
  });

  it('the reason list starts with the values the video shows', () => {
    const values = PRODUCT_DEFAULTS.codeTables.find((t) => t.key === 'tpr-recommendation-reason')!.values;
    expect(values.slice(0, 6).map((v) => v.key)).toEqual([
      'abandoned-infant',
      'mental-injury-abuse',
      'mental-injury-neglect',
      'neglect',
      'parent-convicted-violent-crime',
      'physical-abuse',
    ]);
  });

  it("the product's extra adoption steps are agency settings, on by default (Q12)", () => {
    const table = rules('casework.adoption-requirements');
    expect(table.version).toBe(3);
    for (const key of [
      'step-diligent-search',
      'step-matching-review',
      'step-home-study',
      'step-supervision-period',
      'step-post-placement-visits',
      'step-icpc',
    ])
      expect(evaluate(table, { requirement: key }).outputs[0]).toEqual({ value: 1 });
    expect(evaluate(table, { requirement: 'supervision-days' }).outputs[0]).toEqual({ value: 180 });
  });
});
