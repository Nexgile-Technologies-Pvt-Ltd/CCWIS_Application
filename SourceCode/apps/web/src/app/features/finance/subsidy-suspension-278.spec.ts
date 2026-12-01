import { describe, expect, it } from 'vitest';
import type { SubsidySuspension } from '../../core/api/subsidy-suspension-api';
import {
  blankSuspension,
  canSubmitSuspension,
  SUSPENSION_WORDS,
  suspensionBody,
  suspensionForm,
  suspensionStatus,
} from './subsidy-suspension-ui';

/** Increment 278 (GAP4-7…4-12, GAP4-33…4-36): the suspensions' words and form rules. Synthetic data. */
const system: SubsidySuspension = {
  id: 'SYN-s1',
  version: 1,
  status: 'approved',
  source: 'system',
  reason: 'child-entered-out-of-home-care',
  fromOn: '2025-09-03',
  toOn: null,
  approvedFromOn: '2025-09-03',
  approvedToOn: null,
  notes: 'System generated suspension',
  change: false,
  editable: true,
  decisionNote: null,
  submittedAt: null,
  decidedAt: null,
  approval: null,
};

describe('suspensions (increment 278)', () => {
  it('shows the statuses in words, and a change of an approved one apart', () => {
    expect(suspensionStatus(system)).toEqual({ text: 'Approved', tone: 'success' });
    expect(suspensionStatus({ status: 'review', change: false }).text).toBe('Review');
    expect(suspensionStatus({ status: 'review', change: true }).text).toBe('Review (change)');
    expect(suspensionStatus({ status: 'denied', change: false }).tone).toBe('warning');
  });

  it('enables SUBMIT FOR APPROVAL only after a change (GAP4-8)', () => {
    const start = suspensionForm(system);
    expect(canSubmitSuspension({ ...start }, start)).toBe(false);
    expect(canSubmitSuspension({ ...start, fromOn: '2025-08-04' }, start)).toBe(true);
    expect(canSubmitSuspension({ ...start, toOn: '2025-10-06' }, start)).toBe(true);
    const blank = blankSuspension();
    expect(canSubmitSuspension({ ...blank, reason: 'other' }, blank)).toBe(false);
    expect(canSubmitSuspension({ ...blank, reason: 'other', fromOn: '2025-12-01' }, blank)).toBe(true);
  });

  it('sends an empty end and notes as null', () => {
    expect(suspensionBody({ reason: 'other', fromOn: '2025-12-01', toOn: '', notes: '  ' })).toEqual({
      reason: 'other',
      fromOn: '2025-12-01',
      toOn: null,
      notes: null,
    });
    expect(SUSPENSION_WORDS.adoption.title).toBe('Suspension of payments');
  });
});
