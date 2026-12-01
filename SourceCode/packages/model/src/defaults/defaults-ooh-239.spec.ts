import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { CASE_PLAN_SECTIONS } from './case-plan.js';
import { PRODUCT_DEFAULTS } from './index.js';

const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;
const fields = (section: string) => evaluate(rule('casework.case-plan-fields'), { section }).outputs;

/** Increment 239 (OOH-45, OOH-46; B11 case plan sections; B15 6-month review): the case plan. */
describe('increment 239 case plan', () => {
  it('the workflow: Draft, then the supervisor approves or returns it', () => {
    const wf = PRODUCT_DEFAULTS.workflows.find((w) => w.key === 'casework.case-plan')!;
    expect(wf.initial).toBe('draft');
    const submit = wf.transitions.find((t) => t.action === 'submit')!;
    expect(submit).toMatchObject({ from: ['draft', 'returned'], to: 'submitted' });
    expect(submit.guards).toEqual(['child-in-care', 'questions-answered']);
    expect(wf.transitions.find((t) => t.action === 'approve')?.approval).toBeDefined();
    expect(wf.states.find((s) => s.key === 'superseded')?.terminal).toBe(true);
  });

  it('the sub-tabs are the B11 document sections, then the questions', () => {
    const table = PRODUCT_DEFAULTS.codeTables.find((t) => t.key === 'case-plan-section')!;
    expect(table.values.map((v) => v.label)).toEqual([
      'Social History',
      'Permanency Progress',
      'Service Plan',
      'Legacy YTP',
      'Youth Transition Plan',
      'Case Plan Questions',
    ]);
    expect(table.values.map((v) => v.key)).toEqual([...CASE_PLAN_SECTIONS]);
  });

  it('every automatic field names its source and what the info icon shows', () => {
    for (const section of CASE_PLAN_SECTIONS.filter((s) => s !== 'questions')) {
      const rows = fields(section);
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) {
        expect(String(r['source'])).toMatch(/^(social-history|permanency|fact|fact-open|facts):.+|^note$/);
        expect(String(r['sourceLabel']).length).toBeGreaterThan(5);
      }
    }
    expect(fields('social-history').map((r) => r['source'])).toContain('social-history:placement');
    expect(fields('permanency-progress').map((r) => r['source'])).toEqual(
      expect.arrayContaining([
        'fact-open:removal.placement|removal.living-arrangement',
        'facts:assessment',
        'permanency:primaryGoal',
      ]),
    );
    expect(fields('youth-transition-plan')[0]).toMatchObject({
      source: 'fact:transition-plan.approved',
      minAge: 14,
    });
    expect(fields('legacy-ytp')[0]).toMatchObject({ source: 'note' });
  });

  it('the numbered questions are user input; question 7 is the court order mandates', () => {
    const form = PRODUCT_DEFAULTS.forms.find((f) => f.key === 'casework.case-plan-questions')!;
    const qs = form.sections.flatMap((s) => s.fields);
    expect(qs).toHaveLength(10);
    expect(qs[6]).toMatchObject({ key: 'q7', label: '7. List mandates of court order', type: 'textarea' });
    expect(qs.every((f) => f.required && f.label.startsWith(`${f.key.slice(1)}. `))).toBe(true);
  });

  it('the case plan is reviewed every 6 months', () => {
    expect(evaluate(rule('casework.case-plan-review'), { plan: 'case-plan' }).outputs[0]).toEqual({
      reviewMonths: 6,
    });
  });
});
