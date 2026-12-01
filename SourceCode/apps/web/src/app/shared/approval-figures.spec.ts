import { describe, expect, it } from 'vitest';
import type { ApprovalRow } from '../core/api/ccwis-api';
import { approvalFigures, waitedFor } from './approval-figures';

const NOW = Date.parse('2026-11-03T15:00:00Z');
const row = (over: Partial<ApprovalRow>): ApprovalRow => ({
  id: 'SYN-a',
  version: 0,
  kind: 'investigation.assessment',
  title: 'SYN item',
  summary: '',
  submittedAt: '2026-11-03T12:00:00Z',
  dueAt: null,
  ownSubmission: false,
  link: '/app/home',
  ...over,
});

describe('approval figures (increment 197)', () => {
  it('counts the decisions others submitted, by group, with the longest wait', () => {
    const f = approvalFigures(
      [
        row({ group: 'assessment', event: 'Assessment review', assignedToMe: true }),
        row({
          group: 'case',
          event: 'Case completion',
          submittedAt: '2026-10-31T09:00:00Z',
          dueAt: '2026-11-02T00:00:00Z',
        }),
        row({ group: 'case', event: 'Case request' }),
        row({ group: 'finance', ownSubmission: true, submittedAt: '2026-10-01T00:00:00Z' }),
        row({ group: 'unknown-group' }),
      ],
      NOW,
    );
    expect(f.waiting).toBe(4);
    expect(f.assignedToMe).toBe(1);
    expect(f.overdue).toBe(1);
    expect(f.byGroup).toEqual([
      { key: 'case', label: 'Case decisions', count: 2 },
      { key: 'assessment', label: 'Assessments', count: 1 },
      { key: 'other', label: 'Other', count: 1 },
    ]);
    expect(f.oldest).toEqual({
      what: 'Case completion',
      waited: '3 days',
      submittedAt: '2026-10-31T09:00:00Z',
    });
  });

  it('counts the decisions the 24-hour rule flags, and the late ones (increment 202)', () => {
    const within = (by: string) => ({ hours: 24, reason: 'Unsafe safety decision', by });
    const f = approvalFigures(
      [
        row({ within: within('2026-11-04T12:00:00Z') }),
        row({ within: within('2026-11-03T14:00:00Z') }),
        row({ within: within('2026-11-03T14:00:00Z'), ownSubmission: true }),
        row({ within: null }),
      ],
      NOW,
    );
    expect(f.fast).toEqual({ flagged: 2, late: 1 });
  });

  it('has no oldest when nothing waits', () => {
    const f = approvalFigures([row({ ownSubmission: true })], NOW);
    expect(f.waiting).toBe(0);
    expect(f.byGroup).toEqual([]);
    expect(f.oldest).toBeNull();
  });

  it('says how long in days, hours or under an hour', () => {
    expect(waitedFor('2026-11-02T15:00:00Z', NOW)).toBe('1 day');
    expect(waitedFor('2026-11-03T10:00:00Z', NOW)).toBe('5 hours');
    expect(waitedFor('2026-11-03T14:00:00Z', NOW)).toBe('1 hour');
    expect(waitedFor('2026-11-03T14:30:00Z', NOW)).toBe('under an hour');
  });
});
