import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;
const inbox = (kind: string, subject = kind) =>
  evaluate(rule('work.inbox-groups'), { kind, subject }).outputs[0];
const wording = (kind: string) => evaluate(rule('work.approval-decisions'), { kind }).outputs[0];

/** Increment 249 (spec part B, B4, B6, B10, B12-B14): the approval inbox's labels and wording. */
describe('increment 249 approval inbox wording', () => {
  it('each out-of-home approval kind has the queue label of the video', () => {
    expect(rule('work.inbox-groups').version).toBeGreaterThanOrEqual(5);
    const labels: [string, string, string?][] = [
      ['investigation.case-request', 'Case connect review', 'investigation.case-request.service-connection'],
      ['casework.placement', 'Placement review'],
      ['casework.placement-exit', 'Placement review'],
      ['casework.placement-edit', 'Placement review'],
      ['casework.placement-void', 'Placement review'],
      ['casework.living-arrangement', 'Placement review'],
      ['casework.permanency-plan', 'Permanency plan review'],
      ['casework.permanency-review', 'Permanency plan review'],
      ['casework.removal', 'Removal review'],
      ['casework.service-plan', 'Service plan review'],
      ['casework.case-plan', 'Case plan review'],
      ['casework.transition-plan', 'YTP review'],
    ];
    for (const [kind, event, subject] of labels)
      expect(inbox(kind, subject), kind).toEqual({ group: 'case', event });
    expect(inbox('finance.purchase-authorization')).toEqual({
      group: 'finance',
      event: 'Purchase authorization',
    });
  });

  it('names the return as the video does: Reject, Return to worker or Return (Q-A4)', () => {
    expect(wording('casework.removal')).toEqual({
      returnLabel: 'Reject',
      returnedWord: 'Rejected',
      approvedMessage: 'Child removal approved successfully',
      returnedMessage: '',
    });
    for (const kind of ['casework.permanency-plan', 'casework.permanency-review', 'casework.service-plan'])
      expect(wording(kind), kind).toMatchObject({ returnLabel: 'Reject', returnedWord: 'Rejected' });
    for (const kind of ['casework.placement', 'casework.placement-exit', 'casework.living-arrangement'])
      expect(wording(kind), kind).toMatchObject({
        returnLabel: 'Return to worker',
        returnedWord: 'Returned to worker',
      });
    expect(wording('casework.transition-plan')).toMatchObject({
      returnLabel: 'Return',
      approvedMessage: 'YTP approved successfully',
    });
    // Anything else: Return, and the generic toast.
    expect(wording('finance.purchase-authorization')).toEqual({
      returnLabel: 'Return',
      returnedWord: 'Returned',
      approvedMessage: '',
      returnedMessage: '',
    });
  });
});
