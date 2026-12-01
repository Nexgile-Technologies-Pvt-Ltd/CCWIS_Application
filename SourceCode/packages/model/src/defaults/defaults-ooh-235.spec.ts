import { missingRequired } from '@ccwis/engine-forms';
import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const form = (key: string) => PRODUCT_DEFAULTS.forms.filter((f) => f.key === key);
const workflow = (key: string) => PRODUCT_DEFAULTS.workflows.filter((w) => w.key === key);
const table = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key);

/** Increment 235 (spec part B, B10; OOH-34 to OOH-36): the permanency plan defaults. */
describe('increment 235 permanency plan defaults', () => {
  it('allows APPLA from age 14 (OOH-34)', () => {
    const rules = PRODUCT_DEFAULTS.rules.find((r) => r.key === 'casework.permanency-goal')!;
    expect(rules.version).toBe(3);
    expect(evaluate(rules, { goal: 'appla' }).outputs[0]).toMatchObject({ minAge: 14 });
    expect(evaluate(rules, { goal: 'reunification' }).outputs[0]).toMatchObject({ minAge: 0 });
  });

  it('asks the ten B10 questions word for word, each with an answer and "Explanation required"', () => {
    const [current, ...more] = form('casework.permanency-questions');
    expect(more).toHaveLength(0);
    // Increment 265: v3 puts "Court order received and uploaded" before the ten questions.
    expect(current!.version).toBe(3);
    const questions = { ...current!, sections: current!.sections.filter((s) => s.key !== 'courtOrder') };
    expect(questions!.sections).toHaveLength(10);
    const labels = questions!.sections.map((s) => s.fields[0]!.label);
    expect(labels[0]).toBe(
      "If the permanency plan is to return home or relative placement, is the placement in close proximity to the child's family?",
    );
    expect(labels[6]).toBe('Has a Lifebook been prepared? If no, Explain?');
    expect(labels[8]).toBe('Does the Provider agree with the Permanency Plan?');
    expect(labels[9]).toMatch(/^Discuss services being provided to other significant persons/);
    expect(labels[9]).toMatch(/Explain why child not placed with siblings\.$/);
    for (const s of questions!.sections) {
      expect(s.fields).toHaveLength(2);
      expect(s.fields[1]).toMatchObject({ label: 'Explanation required', type: 'textarea', required: true });
      expect(s.fields[0]!.required).toBe(true);
    }
    expect(questions!.sections.map((s) => s.fields[0]!.codeTable ?? null)).toEqual([
      'yes-no-na',
      null,
      null,
      null,
      null,
      null,
      'yes-no',
      null,
      'yes-no-na',
      null,
    ]);
    // The code field not in the video is gone from the default (the court order is back in v3, 265).
    const keys = questions!.sections.flatMap((s) => s.fields.map((f) => f.key));
    expect(keys).not.toContain('outcomes');
    // Nothing answered: twenty answers are missing (the submit guard reads this).
    expect(missingRequired(questions!, {})).toHaveLength(20);
  });

  it('the plan needs Parent 1 and the questions to submit; the supervisor approves or rejects', () => {
    const [plan, ...more] = workflow('casework.permanency-plan');
    expect(more).toHaveLength(0);
    expect(plan!.version).toBe(2);
    expect(plan!.transitions.find((t) => t.action === 'submit')?.guards).toEqual([
      'goals-recorded',
      'justification-when-needed',
      'child-in-care',
      'parent-recorded',
      'questions-answered',
    ]);
    expect(plan!.states.find((s) => s.key === 'returned')?.label).toBe('Rejected: returned for changes');
  });

  it('the periodic review has a supervisor step', () => {
    const [review] = workflow('casework.permanency-review-approval');
    expect(review!.transitions.map((t) => [t.action, t.from, t.to])).toEqual([
      ['submit', ['none'], 'submitted'],
      ['approve', ['submitted'], 'approved'],
      ['return', ['submitted'], 'returned'],
    ]);
    expect(review!.transitions[1]!.approval?.approverRoles).toEqual(['casework.case.approve']);
  });

  it('labels the TPR and review statuses as data', () => {
    expect(table('permanency-tpr-status')?.values.map((v) => v.key)).toEqual(['none', 'partial', 'all']);
    expect(table('permanency-review-status')?.values.map((v) => v.key)).toEqual([
      'recorded',
      'submitted',
      'approved',
      'returned',
      'due',
      'overdue',
      'not-applicable',
    ]);
  });
});
