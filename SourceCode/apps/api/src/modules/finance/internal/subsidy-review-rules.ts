import type { ErrorDetail } from '@ccwis/contracts';
import type { SubsidyProgram } from './subsidy-rates.js';

/**
 * Increment 277 (GAP3-22, GAP4-37…4-41, ADP4-38; Q7): the annual review of a guardianship or
 * adoption subsidy agreement, pure. Dates are `YYYY-MM-DD`; the months come from
 * `finance.subsidy-parameters` (`annual-review-months`).
 */

/** The review form of each program (Q7: adoption has its own configurable form). */
export const REVIEW_FORMS: Readonly<Record<SubsidyProgram, string>> = {
  guardianship: 'finance.gap-annual-review',
  adoption: 'finance.adoption-annual-review',
};

/** The work-list timer of an agreement's next annual review (one open per agreement). */
export const reviewTimerKey = (agreementId: string) => `subsidy-review:${agreementId}`;

/** A review is open (it blocks "+ Annual review") until it is approved. */
export const OPEN_REVIEW = ['incomplete', 'review', 'denied'] as const;

export interface ReviewLike {
  readonly id: string;
  readonly status: string;
  readonly reviewOn: string;
  readonly submittedAt?: Date | null;
  readonly decidedAt?: Date | null;
}

/** `months` after a date; the 31st of a shorter month falls on its last day (and 29 February on the 28th). */
export function addMonthsOn(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

/**
 * The next annual review due date: the agreement start's anniversary that the approved reviews have
 * not yet covered (each approved review covers one anniversary, in order). Null without a start
 * date, with `months` 0 (reviews off), or when that anniversary falls after the agreement's end.
 */
export function nextReviewDue(input: {
  readonly startOn: string | null;
  readonly endOn: string | null;
  readonly approvedReviews: number;
  readonly months: number;
}): string | null {
  if (!input.startOn || input.months <= 0) return null;
  const due = addMonthsOn(input.startOn, input.months * (input.approvedReviews + 1));
  return input.endOn && due > input.endOn ? null : due;
}

/**
 * The form's default review date (GAP4-38: the current rate period's end): the approved period paying
 * today, else the latest approved period's end, else the next due date, else today.
 */
export function defaultReviewOn(input: {
  readonly today: string;
  readonly approvedPeriods: readonly { readonly beginOn: string; readonly endOn: string }[];
  readonly nextDue: string | null;
}): string {
  const { today, approvedPeriods } = input;
  const current = approvedPeriods.find((p) => p.beginOn <= today && today <= p.endOn);
  if (current) return current.endOn;
  const latest = approvedPeriods
    .map((p) => p.endOn)
    .sort()
    .at(-1);
  return latest ?? input.nextDue ?? today;
}

export interface ReviewFacts {
  readonly reviewOn: string | null;
  readonly completed: boolean;
  readonly signer1SignedOn: string | null;
  readonly directorSignedOn: string | null;
}

/**
 * Guard `answers-complete` of workflow `finance.subsidy-review` (GAP4-38: "they must answer all
 * these questions"; Save is greyed until the required fields are filled): every question answered
 * (`answerProblems`, from the form), "Completed" ticked, the review date, and the primary
 * caregiver's and the director's signature dates. One detail per field.
 */
export function reviewProblems(
  r: ReviewFacts,
  answerProblems: readonly ErrorDetail[],
  who: string,
): ErrorDetail[] {
  const out: ErrorDetail[] = answerProblems.map((p) => ({ ...p, field: `answers.${p.field}` }));
  const add = (field: string, message: string) => out.push({ field, code: 'REQUIRED', message });
  if (!r.reviewOn) add('reviewOn', 'Enter the review date.');
  if (!r.completed) add('completed', 'Tick Completed when the review is complete.');
  if (!r.signer1SignedOn) add('signer1SignedOn', `Enter the primary ${who}'s signature date.`);
  if (!r.directorSignedOn) add('directorSignedOn', "Enter the director's signature date.");
  return out;
}

/**
 * The guardianship planning step's status (`casework.gap-step-order`): approved once a review has
 * been approved (a later review waiting does not lock anything again); otherwise the open review's.
 */
export function reviewStepStatus(
  reviews: readonly Pick<ReviewLike, 'status'>[],
): 'not-started' | 'in-progress' | 'review' | 'returned' | 'approved' {
  if (reviews.some((r) => r.status === 'approved')) return 'approved';
  if (reviews.some((r) => r.status === 'review')) return 'review';
  if (reviews.some((r) => r.status === 'incomplete')) return 'in-progress';
  if (reviews.some((r) => r.status === 'denied')) return 'returned';
  return 'not-started';
}

/** Why "+ Annual review" is disabled, or null. */
export function addReviewBlockedReason(
  agreementStatus: string | null,
  reviews: readonly Pick<ReviewLike, 'status'>[],
): string | null {
  if (agreementStatus !== 'approved') return 'The subsidy agreement must be approved first.';
  if (reviews.some((r) => (OPEN_REVIEW as readonly string[]).includes(r.status)))
    return 'An annual review is incomplete, waiting for approval or denied; finish it first.';
  return null;
}

/** The rail's review facts; each null when there is no data (the widget hides it). */
export interface ReviewRailFacts {
  readonly nextDueOn: string | null;
  readonly overdue: boolean;
  readonly last: {
    readonly reviewOn: string;
    readonly status: string;
    readonly decidedAt: string | null;
  } | null;
  readonly pending: {
    readonly id: string;
    readonly reviewOn: string;
    readonly status: string;
    readonly submittedAt: string | null;
  } | null;
}

export function reviewRail(input: {
  readonly today: string;
  readonly nextDueOn: string | null;
  readonly reviews: readonly ReviewLike[];
}): ReviewRailFacts {
  const decided = input.reviews
    .filter((r) => r.status === 'approved' || r.status === 'denied')
    .sort((a, b) => (a.decidedAt?.getTime() ?? 0) - (b.decidedAt?.getTime() ?? 0))
    .at(-1);
  const pending = input.reviews.find((r) => (OPEN_REVIEW as readonly string[]).includes(r.status)) ?? null;
  return {
    nextDueOn: input.nextDueOn,
    overdue: input.nextDueOn !== null && input.nextDueOn < input.today,
    last: decided
      ? {
          reviewOn: decided.reviewOn,
          status: decided.status,
          decidedAt: decided.decidedAt ? decided.decidedAt.toISOString() : null,
        }
      : null,
    pending: pending
      ? {
          id: pending.id,
          reviewOn: pending.reviewOn,
          status: pending.status,
          submittedAt: pending.submittedAt ? pending.submittedAt.toISOString() : null,
        }
      : null,
  };
}
