import { APPROVAL_DECISIONS } from '@ccwis/model';
import { describe, expect, it } from 'vitest';
import { APPROVAL_WORDING_RULE, approvalWording } from './approval-wording.js';

describe('work.approval-decisions (increment 249, Q-A4)', () => {
  it('is the product default rule the service reads', () => {
    expect(APPROVAL_DECISIONS.key).toBe(APPROVAL_WORDING_RULE);
  });

  it('words the removal as the video does', () => {
    expect(approvalWording(APPROVAL_DECISIONS, 'casework.removal')).toEqual({
      returnLabel: 'Reject',
      returnedWord: 'Rejected',
      approvedMessage: 'Child removal approved successfully',
      returnedMessage: '',
    });
  });

  it('keeps Return for any other kind, and nothing for a tenant without the table', () => {
    expect(approvalWording(APPROVAL_DECISIONS, 'finance.vendor')?.returnLabel).toBe('Return');
    expect(approvalWording(null, 'casework.removal')).toBeNull();
  });

  it('is data: an agency row renames a decision and its toast', () => {
    const agency = {
      ...APPROVAL_DECISIONS,
      version: 2,
      rules: [
        {
          id: 'vendor',
          when: [{ eq: 'finance.vendor' }],
          then: {
            returnLabel: 'Send back',
            returnedWord: '',
            approvedMessage: 'Vendor approved',
            returnedMessage: '',
          },
        },
      ],
    };
    expect(approvalWording(agency, 'finance.vendor')).toEqual({
      returnLabel: 'Send back',
      returnedWord: 'Send back',
      approvedMessage: 'Vendor approved',
      returnedMessage: '',
    });
    expect(approvalWording(agency, 'casework.removal')).toBeNull();
  });
});
