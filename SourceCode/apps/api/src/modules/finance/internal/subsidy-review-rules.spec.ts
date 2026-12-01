import { describe, expect, it } from 'vitest';
import {
  addMonthsOn,
  addReviewBlockedReason,
  defaultReviewOn,
  nextReviewDue,
  REVIEW_FORMS,
  reviewProblems,
  reviewRail,
  reviewStepStatus,
  reviewTimerKey,
} from './subsidy-review-rules.js';

/** Increment 277 (GAP4-37…4-41, ADP4-38; Q7): the annual review rules. */
describe('subsidy annual review rules (increment 277)', () => {
  it('has a separate form per program (Q7) and one timer key per agreement', () => {
    expect(REVIEW_FORMS).toEqual({
      guardianship: 'finance.gap-annual-review',
      adoption: 'finance.adoption-annual-review',
    });
    expect(reviewTimerKey('SYN-A1')).toBe('subsidy-review:SYN-A1');
  });

  it('adds months, keeping month ends in shorter months', () => {
    expect(addMonthsOn('2025-01-29', 12)).toBe('2026-01-29');
    expect(addMonthsOn('2024-02-29', 12)).toBe('2025-02-28');
    expect(addMonthsOn('2025-01-31', 1)).toBe('2025-02-28');
    expect(addMonthsOn('2025-08-15', 24)).toBe('2027-08-15');
  });

  it('is due on the anniversary each approved review has not covered yet', () => {
    const base = { startOn: '2025-01-29', endOn: '2032-09-14', months: 12 };
    expect(nextReviewDue({ ...base, approvedReviews: 0 })).toBe('2026-01-29');
    expect(nextReviewDue({ ...base, approvedReviews: 1 })).toBe('2027-01-29');
    expect(nextReviewDue({ ...base, startOn: null, approvedReviews: 0 })).toBeNull();
    expect(nextReviewDue({ ...base, months: 0, approvedReviews: 0 })).toBeNull();
    expect(nextReviewDue({ ...base, endOn: '2026-01-28', approvedReviews: 0 })).toBeNull();
  });

  it('defaults the review date to the current rate period end (GAP4-38)', () => {
    const periods = [
      { beginOn: '2025-01-29', endOn: '2026-01-28' },
      { beginOn: '2026-01-29', endOn: '2027-01-28' },
    ];
    expect(defaultReviewOn({ today: '2025-12-05', approvedPeriods: periods, nextDue: null })).toBe(
      '2026-01-28',
    );
    expect(defaultReviewOn({ today: '2028-01-01', approvedPeriods: periods, nextDue: null })).toBe(
      '2027-01-28',
    );
    expect(defaultReviewOn({ today: '2025-12-05', approvedPeriods: [], nextDue: '2026-01-29' })).toBe(
      '2026-01-29',
    );
    expect(defaultReviewOn({ today: '2025-12-05', approvedPeriods: [], nextDue: null })).toBe('2025-12-05');
  });

  it('guard answers-complete lists every missing item by field', () => {
    const problems = reviewProblems(
      { reviewOn: '2026-01-28', completed: false, signer1SignedOn: null, directorSignedOn: null },
      [{ field: 'legallyResponsible', code: 'REQUIRED', message: 'Answer this question.' }],
      'caregiver',
    );
    expect(problems.map((p) => p.field)).toEqual([
      'answers.legallyResponsible',
      'completed',
      'signer1SignedOn',
      'directorSignedOn',
    ]);
    expect(problems[2]!.message).toBe("Enter the primary caregiver's signature date.");
    expect(
      reviewProblems(
        {
          reviewOn: '2026-01-28',
          completed: true,
          signer1SignedOn: '2025-12-05',
          directorSignedOn: '2025-12-05',
        },
        [],
        'caregiver',
      ),
    ).toEqual([]);
  });

  it('gives the step status and why a new review cannot be added', () => {
    expect(reviewStepStatus([])).toBe('not-started');
    expect(reviewStepStatus([{ status: 'incomplete' }])).toBe('in-progress');
    expect(reviewStepStatus([{ status: 'denied' }])).toBe('returned');
    expect(reviewStepStatus([{ status: 'review' }])).toBe('review');
    expect(reviewStepStatus([{ status: 'approved' }, { status: 'review' }])).toBe('approved');
    expect(addReviewBlockedReason('review', [])).toMatch(/approved first/);
    expect(addReviewBlockedReason('approved', [{ status: 'denied' }])).toMatch(/finish it first/);
    expect(addReviewBlockedReason('approved', [{ status: 'approved' }])).toBeNull();
  });

  it('gives the rail the next due date, the last decision and the waiting review', () => {
    const rail = reviewRail({
      today: '2026-02-01',
      nextDueOn: '2026-01-29',
      reviews: [
        { id: 'r1', status: 'approved', reviewOn: '2025-01-28', decidedAt: new Date('2025-02-01T10:00:00Z') },
        { id: 'r2', status: 'review', reviewOn: '2026-01-28', submittedAt: new Date('2026-01-30T10:00:00Z') },
      ],
    });
    expect(rail).toEqual({
      nextDueOn: '2026-01-29',
      overdue: true,
      last: { reviewOn: '2025-01-28', status: 'approved', decidedAt: '2025-02-01T10:00:00.000Z' },
      pending: {
        id: 'r2',
        reviewOn: '2026-01-28',
        status: 'review',
        submittedAt: '2026-01-30T10:00:00.000Z',
      },
    });
    expect(reviewRail({ today: '2026-01-01', nextDueOn: null, reviews: [] })).toEqual({
      nextDueOn: null,
      overdue: false,
      last: null,
      pending: null,
    });
  });
});
