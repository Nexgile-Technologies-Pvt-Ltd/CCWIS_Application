import type { KitTone } from '@ccwis/design/angular';
import type { AgreementSigner } from '../../core/api/subsidy-agreement-types';
import type { SubsidyProgram } from '../../core/api/subsidy-rate-api';
import type { SubsidyReviewQuestion } from '../../core/api/subsidy-review-api';

/**
 * Increment 277: what the annual review screens say, pure. The server checks every rule (guard
 * `answers-complete`); `missingItems` only says early what it will refuse.
 */

/** The grid's Approval Status words (GAP4-38: "Review", GAP4-41: "Approved"); never colour alone. */
const STATUS: Readonly<Record<string, readonly [string, KitTone]>> = {
  incomplete: ['Incomplete', 'neutral'],
  review: ['Review', 'info'],
  approved: ['Approved', 'success'],
  denied: ['Denied', 'warning'],
};

export function reviewStatus(status: string): { text: string; tone: KitTone } {
  const [text, tone] = STATUS[status] ?? [status, 'neutral'];
  return { text, tone };
}

/** The labels that differ by program (GAP4-38's caregivers; adoptive parents for adoption, Q7). */
export const REVIEW_WORDS: Readonly<
  Record<
    SubsidyProgram,
    { readonly title: string; readonly signers: Readonly<Record<AgreementSigner, string>> }
  >
> = {
  guardianship: {
    title: 'Guardianship annual review',
    signers: { signer1: 'Primary caregiver', signer2: 'Secondary caregiver', director: 'Director' },
  },
  adoption: {
    title: 'Adoption annual review',
    signers: { signer1: 'Adoptive parent 1', signer2: 'Adoptive parent 2', director: 'Director' },
  },
};

export interface ReviewDraft {
  reviewOn: string;
  answers: Record<string, string | null>;
  completed: boolean;
  signer1SignedOn: string;
  signer2SignedOn: string;
  directorSignedOn: string;
}

/** What still stops the review being sent (GAP4-38: Save is greyed until the required are filled). */
export function missingItems(
  d: ReviewDraft,
  questions: readonly SubsidyReviewQuestion[],
  signers: Readonly<Record<AgreementSigner, string>>,
): string[] {
  const out: string[] = [];
  if (!d.reviewOn) out.push('the review date');
  const unanswered = questions.filter((q) => !d.answers[q.key]).length;
  if (unanswered) out.push(unanswered === 1 ? '1 question' : `${unanswered} questions`);
  if (!d.completed) out.push('Completed');
  if (!d.signer1SignedOn) out.push(`the ${signers.signer1.toLowerCase()} sign date`);
  if (!d.directorSignedOn) out.push('the director sign date');
  return out;
}

/** The label of a saved answer ("Yes", "No"), or "Not answered". */
export function answerText(q: SubsidyReviewQuestion, value: unknown): string {
  if (typeof value !== 'string' || !value) return 'Not answered';
  return q.options.find((o) => o.key === value)?.label ?? value;
}
