import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const table = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key);
const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;
const labels = (key: string) => table(key)!.values.map((v) => v.label);

/** Increment 236 (spec part B, B12; part A OOH-38, OOH-40): the service plan defaults. */
describe('increment 236 service plan defaults', () => {
  it('lists the six video candidacy criteria first, word for word, and keeps the agency values', () => {
    expect(labels('candidacy-criterion').slice(0, 6)).toEqual([
      'Complex Medical Needs',
      'Complex Psychological or Behavioral Needs',
      'Juvenile services involvement',
      'Informal Kinship',
      'Prior Child Welfare Experience',
      'None',
    ]);
    expect(labels('candidacy-criterion')).toHaveLength(11);
  });

  it('lists the six video goals word for word, then the product goals', () => {
    expect(labels('service-plan-goal').slice(0, 6)).toEqual([
      'The continuity of family relationships and connections is preserved for youth',
      "Families have enhanced capacity to provide for their youth's needs",
      'Parenting youth needs are met',
      'Pregnant youth or expecting father needs are met',
      'Youth educational needs are met',
      'Youth are first and foremost protected from abuse and neglect',
    ]);
    expect(labels('plan-item-status')).toEqual(['In Progress', 'Achieved', 'Not Achieved']);
    expect(labels('ebp-reason')).toContain('Youth Not Eligibility based on Age');
  });

  it('needs a status on every goal, objective and action (v3)', () => {
    const t = rule('casework.plan-item-required');
    expect(t.version).toBe(3);
    for (const kind of ['goal', 'objective', 'action'])
      expect(evaluate(t, { kind }).outputs[0]).toMatchObject({ status: true });
    expect(evaluate(t, { kind: 'objective' }).outputs[0]).toMatchObject({
      beneficiaries: false,
      responsiblePerson: false,
    });
    expect(evaluate(t, { kind: 'action' }).outputs[0]).toMatchObject({
      beneficiaries: true,
      responsiblePerson: true,
      startOn: true,
      endOn: true,
    });
  });

  it('sets the age reason from 18 and leaves it to the worker below', () => {
    const t = rule('casework.candidacy-age-reason');
    expect(evaluate(t, { age: 18 }).outputs[0]).toEqual({ ebpReason: 'not-eligible-age' });
    expect(evaluate(t, { age: 17 }).outputs[0]).toEqual({ ebpReason: '' });
    expect(evaluate(t, { age: null }).outputs[0]).toEqual({ ebpReason: '' });
    expect(table('ebp-reason')!.values.some((v) => v.key === 'not-eligible-age')).toBe(true);
  });

  it('offers the out-of-home document when a child is in care, the in-home one always', () => {
    const t = rule('casework.service-plan-documents');
    expect(evaluate(t, { outOfHome: true }).outputs[0]).toEqual({ documents: 'in-home,out-of-home' });
    expect(evaluate(t, { outOfHome: false }).outputs[0]).toEqual({ documents: 'in-home' });
  });
});
