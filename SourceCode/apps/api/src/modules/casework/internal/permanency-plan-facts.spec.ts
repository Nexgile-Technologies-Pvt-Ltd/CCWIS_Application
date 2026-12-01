import { describe, expect, it } from 'vitest';
import {
  addDays,
  mayDecide,
  overdueDays,
  planReviewStatus,
  proceedTarget,
  reviewDueOn,
  tprSummary,
} from './permanency-plan-facts.js';

const P1 = 'SYN-parent-1';
const P2 = 'SYN-parent-2';
const right = (parentPersonId: string, effectiveOn: string, status = 'terminated') => ({
  parentPersonId,
  status,
  effectiveOn,
  appealed: false,
});

/** Increment 235 (B10): TPR status, plan review status and who decides on the record page. */
describe('permanency plan facts', () => {
  it('TPR status: none, one parent, or every parent on the plan', () => {
    expect(tprSummary([], P1, P2)).toEqual({ status: 'none', parent1: null, parent2: null });
    expect(tprSummary([right(P1, '2026-06-01')], P1, P2)).toMatchObject({
      status: 'partial',
      parent1: { effectiveOn: '2026-06-01', status: 'terminated' },
      parent2: null,
    });
    expect(
      tprSummary([right(P1, '2026-06-01'), right(P2, '2026-07-01', 'relinquished')], P1, P2),
    ).toMatchObject({ status: 'all', parent2: { effectiveOn: '2026-07-01', status: 'relinquished' } });
    // Only Parent 1 on the plan: ending their rights ends them all.
    expect(tprSummary([right(P1, '2026-06-01')], P1, null).status).toBe('all');
    // Another person's rights do not count; the earliest record of a parent does.
    expect(tprSummary([right('SYN-other', '2026-01-01')], P1, null).status).toBe('none');
    expect(
      tprSummary([right(P1, '2026-08-01'), right(P1, '2026-05-01')], P1, null).parent1?.effectiveOn,
    ).toBe('2026-05-01');
  });

  it('plan review status: only the current plan, waiting, due or overdue', () => {
    // Increment 265: due dates are calendar days (the rule gives a date, not a time).
    const now = '2026-11-05';
    const later = '2027-05-01';
    const earlier = '2026-11-01';
    expect(planReviewStatus('draft', null, later, now)).toBe('not-applicable');
    expect(planReviewStatus('approved', 'submitted', earlier, now)).toBe('submitted');
    expect(planReviewStatus('approved', 'approved', later, now)).toBe('due');
    expect(planReviewStatus('approved', 'returned', earlier, now)).toBe('overdue');
    expect(planReviewStatus('approved', null, null, now)).toBe('not-applicable');
  });

  it('the supervisor decides on the page; never the sender', () => {
    const caps = ['casework.case.approve'];
    expect(mayDecide(null, { userId: 'a', caps })).toBe(false);
    expect(mayDecide({ submittedBy: 'a', assignedTo: null }, { userId: 'a', caps })).toBe(false);
    expect(mayDecide({ submittedBy: 'a', assignedTo: null }, { userId: 'b', caps })).toBe(true);
    expect(mayDecide({ submittedBy: 'a', assignedTo: 'c' }, { userId: 'b', caps })).toBe(false);
    expect(
      mayDecide(
        { submittedBy: 'a', assignedTo: 'c' },
        { userId: 'b', caps: [...caps, 'workflow.approval.reassign'] },
      ),
    ).toBe(true);
    expect(mayDecide({ submittedBy: 'a', assignedTo: null }, { userId: 'b', caps: [] })).toBe(false);
  });

  it('review due date (Q4): latest open removal + 180 days; blank without an open removal', () => {
    const rule = { basis: 'latest-open-removal', days: 180 };
    // The videos: 01/15 → 07/14; 08/04 → 01/31 of the next year; 05/01 → 10/28.
    expect(reviewDueOn(rule, { latestOpenRemovalOn: '2025-01-15', approvedOn: '2025-02-01' })).toBe(
      '2025-07-14',
    );
    expect(reviewDueOn(rule, { latestOpenRemovalOn: '2025-08-04', approvedOn: null })).toBe('2026-01-31');
    expect(reviewDueOn(rule, { latestOpenRemovalOn: '2025-05-01', approvedOn: null })).toBe('2025-10-28');
    expect(reviewDueOn(rule, { latestOpenRemovalOn: null, approvedOn: '2025-02-01' })).toBeNull();
    // The rule before 265, if an agency keeps it; a plan that is not reviewed has no date.
    const approval = { basis: 'plan-approval', days: 180 };
    expect(reviewDueOn(approval, { latestOpenRemovalOn: null, approvedOn: '2025-02-01' })).toBe('2025-07-31');
    expect(
      reviewDueOn({ basis: 'none', days: 0 }, { latestOpenRemovalOn: '2025-01-15', approvedOn: null }),
    ).toBeNull();
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
  });

  it('overdue days: "(144 days overdue)" counts whole days after the due date', () => {
    expect(overdueDays('2025-07-14', '2025-12-05')).toBe(144);
    expect(overdueDays('2025-10-28', '2025-12-08')).toBe(41);
    expect(overdueDays('2025-07-14', '2025-07-14')).toBe(0);
    expect(overdueDays('2026-01-31', '2025-12-05')).toBe(0);
    expect(overdueDays(null, '2025-12-05')).toBe(0);
  });

  it('Proceed: only the current plan, into guardianship or adoption planning', () => {
    expect(proceedTarget('approved', 'guardianship', 'guardianship')).toBe('guardianship');
    expect(proceedTarget('approved', 'adoption', 'guardianship')).toBe('adoption');
    expect(proceedTarget('approved', 'reunification', 'adoption')).toBe('adoption');
    expect(proceedTarget('approved', 'reunification', 'relative')).toBeNull();
    expect(proceedTarget('approved', 'reunification', null)).toBeNull();
    for (const status of ['draft', 'submitted', 'returned', 'ended', 'superseded'])
      expect(proceedTarget(status, 'guardianship', null)).toBeNull();
  });
});
