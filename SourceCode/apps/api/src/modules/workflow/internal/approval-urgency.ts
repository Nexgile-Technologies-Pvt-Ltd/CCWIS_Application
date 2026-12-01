import { type DecisionTable, evaluate } from '@ccwis/engine-rules';
import { assessmentLink } from './assessment-lifecycle.js';

/** Increment 202 (A-12, owner decision Q6): the rule that flags approvals needing a fast decision. */
export const APPROVAL_24H_RULE = 'work.approval-24h';

/** Increment 202: why and by when an approval needs its decision (the inbox's 24-hour flag). */
export interface ApprovalWithin {
  readonly hours: number;
  readonly reason: string;
  /** Submission time plus the rule's hours, ISO. */
  readonly by: string;
}

/** The facts of one pending approval the rule reads. */
export interface UrgencyFacts {
  readonly kind: string;
  /** The assessment template (empty for other kinds). */
  readonly template: string;
  /** The assessment result (empty when there is none). */
  readonly result: string;
  readonly submittedAt: Date;
}

/**
 * Evaluates `work.approval-24h` for one approval: null when the rule gives no hours (or is not
 * configured), else the hours, the reason and the deadline. The rule is data (PR5); this only reads it.
 */
export function approvalWithin(table: DecisionTable | null, f: UrgencyFacts): ApprovalWithin | null {
  if (!table) return null;
  const out = evaluate(table, { kind: f.kind, template: f.template, result: f.result }).outputs[0];
  const hours = Number(out?.['hours'] ?? 0);
  if (!Number.isFinite(hours) || hours <= 0) return null;
  return {
    hours,
    reason: String(out?.['reason'] ?? ''),
    by: new Date(f.submittedAt.getTime() + hours * 3_600_000).toISOString(),
  };
}

/**
 * Increment 202 (A-13): the approval link of an assessment kind — the instance itself on its case
 * (`?assessment=<id>`, opened by the case pages since increment 201) for a viewer who can read the
 * case, and no link ('') for one who cannot, rather than a page that refuses them.
 */
export function assessmentApprovalLink(
  recordType: 'investigation.case' | 'casework.service-case',
  readKey: string,
) {
  return (
    caseId: string,
    granted: readonly string[],
    subject?: { readonly subjectId: string },
  ): string | undefined => {
    if (!granted.includes(readKey)) return '';
    return subject ? assessmentLink(recordType, caseId, subject.subjectId) : undefined;
  };
}
