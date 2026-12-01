import { subsidyAgreement, subsidyAnnualReview } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { SERVICE_CASE_RECORD, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import {
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { readSubsidyParameters, SUBSIDY_TABLES } from './subsidy-parameters.js';
import { nextReviewDue, reviewTimerKey } from './subsidy-review-rules.js';
import { effectiveAgreementEnd, type SubsidyProgram } from './subsidy-rates.js';

type AgreementRow = typeof subsidyAgreement.$inferSelect;
export type ReviewRow = typeof subsidyAnnualReview.$inferSelect;
const PROGRAM_WORD: Record<SubsidyProgram, string> = { guardianship: 'Guardianship', adoption: 'Adoption' };

/**
 * Increment 277: the next annual review of an agreement (the start's anniversary every
 * `annual-review-months`, `finance.subsidy-parameters`) and its work-list timer
 * `subsidy-review:{agreementId}` for the family worker. Started when the agreement is approved,
 * satisfied and started again for the next anniversary when a review is approved.
 */
@Injectable()
export class SubsidyReviewSchedule {
  constructor(
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TIMERS) private readonly timers: Timers,
  ) {}

  reviews(tx: Tx, agreementId: string): Promise<ReviewRow[]> {
    return tx.db
      .select()
      .from(subsidyAnnualReview)
      .where(eq(subsidyAnnualReview.agreementId, agreementId))
      .orderBy(asc(subsidyAnnualReview.reviewOn), asc(subsidyAnnualReview.createdAt));
  }

  /** The next due date from the agreement and its approved reviews. */
  async nextDue(tx: Tx, a: AgreementRow, reviews?: readonly ReviewRow[]): Promise<string | null> {
    const rows = reviews ?? (await this.reviews(tx, a.id));
    const params = await readSubsidyParameters(this.defs, tx);
    return nextReviewDue({
      startOn: a.startOn,
      endOn: effectiveAgreementEnd(a),
      approvedReviews: rows.filter((r) => r.status === 'approved').length,
      months: params.annualReviewMonths,
    });
  }

  /**
   * Satisfies the agreement's open review timer and starts the next one (none when reviews are off,
   * the agreement has no start, or the next anniversary is after its end). Only an approved
   * agreement is reviewed.
   */
  async reschedule(tx: Tx, agreementId: string): Promise<void> {
    const [a] = await tx.db.select().from(subsidyAgreement).where(eq(subsidyAgreement.id, agreementId));
    if (!a) return;
    const key = reviewTimerKey(a.id);
    await this.timers.satisfy(tx, a.caseId, key);
    if (a.status !== 'approved') return;
    const due = await this.nextDue(tx, a);
    if (!due) return;
    const ctx = await this.cases.context(tx, a.caseId);
    await this.timers.start(tx, {
      recordType: SERVICE_CASE_RECORD,
      recordId: a.caseId,
      key,
      label: `${PROGRAM_WORD[a.program as SubsidyProgram]} annual review due · ${ctx.caseNumber}`,
      dueAt: new Date(`${due}T12:00:00Z`),
      ownerUserId: ctx.familyWorkerId ?? ctx.supervisorId,
      ruleRef: `${SUBSIDY_TABLES.parameters}:annual-review-months`,
    });
  }

  /** The agreement's approval starts its first review timer (any program). */
  async agreementApproved(tx: Tx, agreementId: string): Promise<void> {
    const [a] = await tx.db
      .select({ id: subsidyAgreement.id })
      .from(subsidyAgreement)
      .where(and(eq(subsidyAgreement.id, agreementId), eq(subsidyAgreement.status, 'approved')));
    if (a) await this.reschedule(tx, a.id);
  }
}
