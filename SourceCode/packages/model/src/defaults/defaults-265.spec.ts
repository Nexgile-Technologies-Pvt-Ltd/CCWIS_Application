import { missingRequired } from '@ccwis/engine-forms';
import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const table = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key);

/** Increment 265: permanency plan fidelity (GAP1-5, GAP1-17, GAP4-5, ADP1-5, ADP1-12; decision Q4). */
describe('increment 265 permanency plan defaults', () => {
  it('names the guardianship goals as the plan form does', () => {
    const goals = table('permanency-goal')!.values;
    expect(goals.find((v) => v.key === 'guardianship-relative')?.label).toBe('Guardianship by a relative');
    expect(goals.find((v) => v.key === 'guardianship-non-relative')?.label).toBe(
      'Guardianship by a non-relative',
    );
    expect(goals.find((v) => v.key === 'adoption-non-relative')?.label).toBe('Adoption by a non-relative');
    // The goal family (Proceed, the planning start guards) is unchanged.
    const rules = PRODUCT_DEFAULTS.rules.find((r) => r.key === 'casework.permanency-goal')!;
    expect(evaluate(rules, { goal: 'guardianship-relative' }).outputs[0]).toMatchObject({
      family: 'guardianship',
    });
  });

  it('questions v3: "Court order received and uploaded" (optional) before the ten required questions', () => {
    const forms = PRODUCT_DEFAULTS.forms.filter((f) => f.key === 'casework.permanency-questions');
    expect(forms).toHaveLength(1);
    const [form] = forms;
    expect(form!.version).toBe(3);
    expect(form!.sections).toHaveLength(11);
    expect(form!.sections[0]!.fields).toEqual([
      { key: 'courtOrderReceived', label: 'Court order received and uploaded', type: 'checkbox' },
    ]);
    // The checkbox is not required; the twenty answers and explanations still are (defect D1).
    expect(missingRequired(form!, {})).toHaveLength(20);
  });

  it('the review is due 180 days after the latest open removal, for the current plan only (Q4)', () => {
    const rules = PRODUCT_DEFAULTS.rules.find((r) => r.key === 'casework.permanency-review-due')!;
    expect(rules.version).toBe(1);
    expect(evaluate(rules, { planStatus: 'approved' }).outputs[0]).toEqual({
      basis: 'latest-open-removal',
      days: 180,
    });
    for (const planStatus of ['draft', 'submitted', 'returned', 'ended', 'superseded'])
      expect(evaluate(rules, { planStatus }).outputs[0]).toEqual({ basis: 'none', days: 0 });
  });
});
