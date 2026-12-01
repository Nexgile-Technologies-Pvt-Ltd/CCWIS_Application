import { describe, expect, it } from 'vitest';
import type { ApprovalTrailRow } from '../core/api/approval-trail-types';
import { trailError, trailStatus, trailText, trailTone } from './approval-trail';

/** Increment 231 (OOH-D-32): the approval trail's words. Synthetic data only. */
const row: ApprovalTrailRow = {
  id: 'SYN-T1',
  kind: 'casework.placement',
  title: 'Placement · SYN-SC-0001',
  status: 'returned',
  requestedAt: '2026-11-03T15:00:00Z',
  requestedByName: 'SYN Case Worker',
  assignedToName: null,
  decidedAt: '2026-11-03T16:00:00Z',
  decidedByName: 'SYN Supervisor',
  justification: '',
  note: 'SYN: add the provider phone.',
};

describe('approval trail words (increment 231)', () => {
  it('says each status in words, with a tone that only repeats it', () => {
    expect(trailStatus('pending')).toBe('Waiting for approval');
    expect(trailStatus('approved')).toBe('Approved');
    expect(trailStatus('returned')).toBe('Returned to worker');
    expect(trailStatus('cancelled')).toBe('Cancelled');
    expect(trailStatus('something-new')).toBe('something-new');
    expect(trailTone('approved')).toBe('success');
    expect(trailTone('returned')).toBe('warning');
    expect(trailTone('something-new')).toBe('neutral');
  });

  it('says a refusal as a refusal, and anything else as a load failure', () => {
    expect(trailError(403)).toMatch(/do not have access/);
    expect(trailError(500)).toMatch(/could not be loaded/);
    expect(trailError(0)).toMatch(/could not be loaded/);
  });

  it('shows a dash for an empty justification or reason', () => {
    expect(trailText(row, 'justification')).toBe('—');
    expect(trailText(row, 'note')).toBe('SYN: add the provider phone.');
  });
});
