// approval-columns.ts imports the design system's Angular barrel: load the JIT compiler first.
import '@angular/compiler';
import type { GridColumn } from '@ccwis/design/angular';
import { describe, expect, it } from 'vitest';
import type { ApprovalRow } from '../../core/api/queue-types';
import { inboxColumns, TAB_COLUMNS } from './approval-columns';
import {
  commentProblem,
  confirmHeading,
  confirmLabel,
  decisionToast,
  historyWord,
  returnLabel,
} from './approval-decision';

const wording = (returnLabel: string, returnedWord: string, approvedMessage = '') => ({
  returnLabel,
  returnedWord,
  approvedMessage,
  returnedMessage: '',
});
const removal = {
  title: 'Child removal · SVC-26-00249',
  wording: wording('Reject', 'Rejected', 'Child removal approved successfully'),
};
const ytp = {
  title: 'YTP · SVC-26-00249',
  wording: wording('Return', 'Returned', 'YTP approved successfully'),
};
const placement = {
  title: 'Placement · SVC-26-00249',
  wording: wording('Return to worker', 'Returned to worker'),
};
const plain = { title: 'Vendor · SYN Vendor', wording: null };

describe('the approval decision words (increment 249, part B, Q-A4)', () => {
  it('asks "Please confirm decision : <Approved|Rejected|Returned>"', () => {
    expect(confirmHeading(removal, 'approve')).toBe('Please confirm decision : Approved');
    expect(confirmHeading(removal, 'return')).toBe('Please confirm decision : Rejected');
    expect(confirmHeading(placement, 'return')).toBe('Please confirm decision : Returned to worker');
    expect(confirmHeading(plain, 'return')).toBe('Please confirm decision : Returned');
  });

  it('names the return as the video does, generic without wording', () => {
    expect([removal, placement, ytp, plain].map(returnLabel)).toEqual([
      'Reject',
      'Return to worker',
      'Return',
      'Return',
    ]);
    expect(confirmLabel(removal, 'approve')).toBe('Approve');
    expect(confirmLabel(removal, 'return')).toBe('Reject');
  });

  it('needs a comment on reject or return only', () => {
    expect(commentProblem(removal, 'return', '  ')).toBe('Enter a comment before you choose Reject.');
    expect(commentProblem(removal, 'return', 'SYN: the checklist is incomplete')).toBeNull();
    expect(commentProblem(removal, 'approve', '')).toBeNull();
  });

  it('toasts word for word: the handler first, then the kind, then the generic words', () => {
    expect(decisionToast(removal, 'approve')).toBe('Child removal approved successfully');
    expect(decisionToast(ytp, 'approve')).toBe('YTP approved successfully');
    expect(decisionToast(plain, 'approve', { toast: 'Forwarded to funding approval' })).toBe(
      'Forwarded to funding approval',
    );
    expect(decisionToast(plain, 'approve', {})).toBe('Approved: Vendor · SYN Vendor');
    expect(decisionToast(removal, 'return')).toBe('Rejected: Child removal · SVC-26-00249');
    expect(decisionToast(placement, 'return')).toBe('Returned to worker: Placement · SVC-26-00249');
  });

  it('keeps the word in the history', () => {
    expect(historyWord({ ...removal, status: 'returned' })).toBe('Rejected');
    expect(historyWord({ ...removal, status: 'approved' })).toBe('Approved');
    expect(historyWord({ ...plain, status: 'returned' })).toBe('Returned');
  });
});

describe('the inbox columns per tab are data (increment 249)', () => {
  const col = (key: string): GridColumn<ApprovalRow> => ({ key, label: key, value: () => '' });
  const product = ['title', 'event', 'summary', 'by', 'to', 'submitted', 'due'].map(col);
  const actions = [col('approve'), col('return')];
  const keys = (tab: keyof typeof TAB_COLUMNS) =>
    inboxColumns(tab, product, actions, () => 'kind').map((c) => c.key);

  it("keeps 238's finance columns: the B13 set, then summary, assigned to and due", () => {
    expect(keys('finance')).toEqual([
      'case',
      'pa',
      'hoh',
      'received',
      'submitted',
      'type',
      'subType',
      'event',
      'summary',
      'to',
      'due',
      'approve',
      'return',
    ]);
  });

  it('cases and assessments keep assigned to and due; all and other the product columns', () => {
    expect(keys('case').slice(-4)).toEqual(['to', 'due', 'approve', 'return']);
    expect(keys('assessment')).toContain('h24');
    expect(keys('all')).toEqual([...product.map((c) => c.key), 'approve', 'return']);
    expect(keys('other')).toEqual(keys('all'));
  });
});
