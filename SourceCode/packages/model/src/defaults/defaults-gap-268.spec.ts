import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { GAP_STEP_KEYS } from './guardianship-268.js';
import { PRODUCT_DEFAULTS } from './index.js';

const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;

/** Increment 268 (GAP1-18, GAP1-26, GAP2-7, GAP2-13, GAP3-14): the planning steps and the inbox. */
describe('increment 268 guardianship planning defaults', () => {
  it('the seven steps in the video order, each after the one before (closing after the disclosure)', () => {
    const table = rule('casework.gap-step-order');
    expect(table.version).toBeGreaterThanOrEqual(1);
    const rows = GAP_STEP_KEYS.map((step) => evaluate(table, { step }).outputs[0]!);
    expect(rows.map((r) => r['label'])).toEqual([
      'Application',
      'Agreement',
      'Disclosure checklist',
      'Closing checklist',
      'Subsidy rate',
      'Annual review',
      'Suspension',
    ]);
    expect(rows.map((r) => r['order'])).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(rows.map((r) => [r['after'], r['needs']])).toEqual([
      ['', ''],
      ['application', 'approved'],
      ['agreement', 'approved'],
      ['disclosure', 'approved'],
      ['closing', 'saved'],
      ['subsidy-rate', 'approved'],
      ['subsidy-rate', 'approved'],
    ]);
    expect(evaluate(table, { step: 'disclosure' }).outputs[0]!['firstMessage']).toBe(
      'Complete the disclosure checklist first.',
    );
  });

  it('guardianship approvals are in "Guardianship and adoption" with "Guardianship … review"', () => {
    const inbox = (kind: string, subject = 'casework.guardianship') =>
      evaluate(rule('work.inbox-groups'), { kind, subject }).outputs[0];
    expect(rule('work.inbox-groups').version).toBeGreaterThanOrEqual(6);
    expect(inbox('casework.gap-application')).toEqual({
      group: 'guardianship-adoption',
      event: 'Guardianship application review',
    });
    expect(inbox('casework.gap-disclosure')).toEqual({
      group: 'guardianship-adoption',
      event: 'Guardianship disclosure review',
    });
    // The subsidy records are named by the title they are sent with (guardianship or adoption).
    expect(inbox('finance.subsidy-rate', 'finance.subsidy-rate')).toEqual({
      group: 'guardianship-adoption',
      event: '',
    });
    expect(inbox('casework.break-the-link', 'casework.adoption')).toEqual({
      group: 'guardianship-adoption',
      event: 'Adoption record review',
    });
    // Increment 285 (ADR-014): the retired assistance agreement kinds are no longer listed.
    expect(inbox('finance.assistance-agreement')).toMatchObject({ group: 'other' });
  });
});
