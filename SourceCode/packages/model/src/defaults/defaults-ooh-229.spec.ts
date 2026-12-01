import { evaluate } from '@ccwis/engine-rules';
import { availableActions, planTransition } from '@ccwis/engine-workflow';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const table = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key)!;
const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;
const flow = () => PRODUCT_DEFAULTS.workflows.find((w) => w.key === 'casework.living-arrangement')!;
const worker = { userId: 'SYN-W', roles: ['casework.case.use'] };
const supervisor = { userId: 'SYN-S', roles: ['casework.case.approve'] };

/** Increment 229: living arrangement workflow v3, types, discharge lists, messages, the entry rule. */
describe('increment 229 living arrangement defaults', () => {
  it('OOH-D-42 (Q-6): a returned arrangement is editable and sent again; one in Review is editable', () => {
    const f = flow();
    expect(f.version).toBe(3);
    expect(f.states.find((s) => s.key === 'returned')?.terminal).toBeFalsy();
    expect(planTransition(f, 'submitted', 'return', supervisor).to).toBe('returned');
    expect(planTransition(f, 'returned', 'edit', worker).to).toBe('returned');
    expect(planTransition(f, 'submitted', 'edit', worker).to).toBe('submitted');
    expect(planTransition(f, 'returned', 'resubmit', worker).to).toBe('submitted');
    expect(availableActions(f, 'active', worker)).not.toContain('edit');
    expect(() => planTransition(f, 'returned', 'resubmit', supervisor)).toThrow();
  });

  it('OOH-D-37 and OOH-50: the type list adds the juvenile services facility and summer camp', () => {
    const types = table('living-arrangement-type').values;
    expect(types.find((v) => v.key === 'juvenile-services-facility')?.label).toBe(
      'Juvenile services funded facility/not detention',
    );
    expect(types.find((v) => v.key === 'summer-camp')?.label).toBe('Summer camp');
    const la = rule('casework.living-arrangement');
    for (const type of ['juvenile-services-facility', 'summer-camp']) {
      const out = evaluate(la, { type }).outputs[0]!;
      expect([out['overlapFamily'], out['healthRecordType'], out['approvalMessage']]).toEqual(['', '', '']);
    }
  });

  it('B7: overlap families are only kin with kin and hospital with hospital', () => {
    const la = rule('casework.living-arrangement');
    const family = (type: string) => evaluate(la, { type }).outputs[0]?.['overlapFamily'];
    expect(family('relative-fictive-kin')).toBe('kin');
    for (const t of [
      'er-medical',
      'er-psychiatric',
      'inpatient-medical',
      'inpatient-psychiatric',
      'hospital',
    ])
      expect(family(t)).toBe('hospital');
    for (const t of ['fathers-home', 'mothers-home', 'college', 'foster-care-home', 'runaway'])
      expect(family(t)).toBe('');
  });

  it('OOH-D-47: every hospital type tells the approver to check Health › Hospitalization', () => {
    const la = rule('casework.living-arrangement');
    expect(la.version).toBe(7);
    for (const type of [
      'er-medical',
      'er-psychiatric',
      'inpatient-medical',
      'inpatient-psychiatric',
      'hospital',
    ])
      expect(String(evaluate(la, { type }).outputs[0]?.['approvalMessage'])).toContain(
        'Person Profile → Health tab → Hospitalization sub tab',
      );
    expect(evaluate(la, { type: 'fathers-home' }).outputs[0]?.['approvalMessage']).toBe('');
  });

  it('OOH-D-45 (Q-8): the two discharge lists exist with placeholder values', () => {
    for (const key of ['hospital-discharge-recommendation', 'placement-after-discharge'])
      expect(table(key).values.map((v) => v.key)).toEqual([
        'home-with-caregiver',
        'current-placement',
        'new-placement',
        'residential-treatment',
        'other',
      ]);
  });

  it('the out-of-home rule: an Out of Home program sends living arrangements to the placement tab', () => {
    const entry = rule('casework.living-arrangement-entry');
    expect(evaluate(entry, { programArea: 'out-of-home' }).outputs[0]?.['entry']).toBe('placement-tab');
    expect(evaluate(entry, { programArea: 'in-home' }).outputs[0]?.['entry']).toBe('profile');
  });
});
