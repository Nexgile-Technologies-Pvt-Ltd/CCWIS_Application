import {
  ConcurrencyConflictError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { permanencyReview } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  addHours,
  APPROVAL_QUEUE,
  APPROVAL_REGISTRY,
  type ApprovalDecision,
  type ApprovalQueue,
  type ApprovalRegistry,
  DEFINITION_READER,
  type DefinitionReader,
  type PendingApproval,
} from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertFamilyWorker, caseworkHours, loadCase } from './casework.store.js';
import { PermanencyService } from './permanency.service.js';
import { validatedForm } from './validated-form.js';

type ReviewRow = typeof permanencyReview.$inferSelect;

export const REVIEW_FORM = 'casework.permanency-review';
/** Increment 235: the review's supervisor step (workflow, approval kind and subject type). */
export const REVIEW_WORKFLOW = 'casework.permanency-review-approval';
export const REVIEW_KIND = 'casework.permanency-review';

export type ReviewInput =
  | { reviewedOn: string; remainsAppropriate: boolean; progress: string; barriers?: string | undefined }
  | { reviewedOn: string; answers: FormResponse };

/**
 * The periodic permanency plan review (FD 15; increments 12 and 26) with the supervisor step of
 * spec part B, B10 (increment 235): the worker SUBMITs the review of the current plan; the
 * supervisor APPROVEs it, and when the primary plan remains the same the next review is due from
 * the review date, or REJECTs it (the queue's return, with a note) and the worker records a new
 * review. One review per plan waits at a time.
 */
@Injectable()
export class PermanencyReviews implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly plans: PermanencyService,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: [REVIEW_KIND],
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
    });
  }

  submit(actor: ActorContext, planId: string, raw: ReviewInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const plan = await this.plans.load(tx, planId);
      const row = await loadCase(tx, plan.caseId);
      assertFamilyWorker(row, actor.userId, caps);
      if (plan.status !== 'approved')
        throw new InvalidTransitionError('Only the current (approved) plan is reviewed.');
      if (raw.reviewedOn > (await this.calendar.today(tx)))
        throw new ValidationError('The review date cannot be in the future.');
      if ((await this.forPlans(tx, [planId])).some((r) => r.status === 'submitted'))
        throw new InvalidTransitionError("A review of this plan is waiting for the supervisor's decision.");
      const { input, responseId } = await this.answers(tx, planId, raw);
      const { definition, version } = await this.defs.currentWorkflow(tx, REVIEW_WORKFLOW);
      const next = planTransition(definition, definition.initial, 'submit', {
        userId: actor.userId,
        roles: caps,
      });
      const [created] = await tx.db
        .insert(permanencyReview)
        .values({
          responseId,
          agencyId: actor.agencyId,
          caseId: plan.caseId,
          planId,
          reviewedOn: input.reviewedOn,
          remainsAppropriate: input.remainsAppropriate,
          progress: input.progress.trim(),
          barriers: input.barriers?.trim() || null,
          status: next.to,
          workflowVersion: version,
          submittedBy: actor.userId,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      if (!created) throw new Error('Insert returned nothing');
      const due = await caseworkHours(tx, this.defs, 'permanency-plan-approval');
      await this.approvals.submit(tx, {
        subjectType: REVIEW_KIND,
        subjectId: created.id,
        recordType: SERVICE_CASE_RECORD,
        recordId: plan.caseId,
        kind: REVIEW_KIND,
        title: `Permanency plan review v${plan.versionNo} · ${row.caseNumber}`,
        summary: input.remainsAppropriate
          ? 'The primary permanency plan remains the same'
          : 'The primary permanency plan needs to change',
        dueAt: addHours(tx.now, due.hours),
      });
      await tx.audit({
        action: 'casework.permanency-review-submitted',
        entityType: SERVICE_CASE_RECORD,
        entityId: plan.caseId,
        after: { planId, reviewId: created.id, remainsAppropriate: input.remainsAppropriate },
      });
      return created;
    });
  }

  /** Reviews of the plans, newest first. */
  forPlans(tx: Tx, planIds: readonly string[]): Promise<ReviewRow[]> {
    if (!planIds.length) return Promise.resolve([]);
    return tx.db
      .select()
      .from(permanencyReview)
      .where(inArray(permanencyReview.planId, [...planIds]))
      .orderBy(desc(permanencyReview.reviewedOn), desc(permanencyReview.createdAt));
  }

  /**
   * The review as the configured form `casework.permanency-review` (Q12-2, increment 26): its
   * `remainsAppropriate`, `progress` and `barriers` answers drive the plan; the rest are kept as
   * answered. The earlier fixed fields are still accepted.
   */
  private async answers(tx: Tx, planId: string, raw: ReviewInput) {
    if (!('answers' in raw)) return { input: raw, responseId: null };
    const { definition, version } = await validatedForm(tx, this.defs, this.codes, REVIEW_FORM, raw.answers);
    const responseId = await this.responses.save(tx, {
      formKey: definition.key,
      formVersion: version,
      subjectType: 'casework.permanency-plan',
      subjectId: planId,
      answers: raw.answers,
    });
    const text = (k: string) => String(raw.answers[k] ?? '').trim();
    return {
      input: {
        reviewedOn: raw.reviewedOn,
        remainsAppropriate: raw.answers['remainsAppropriate'] === true,
        progress: text('progress'),
        barriers: text('barriers') || undefined,
      },
      responseId,
    };
  }

  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ): Promise<void> {
    const [review] = await tx.db
      .select()
      .from(permanencyReview)
      .where(eq(permanencyReview.id, request.subjectId));
    if (!review) throw new NotFoundError('Permanency plan review not found');
    const definition = await this.defs.workflowAt(tx, REVIEW_WORKFLOW, review.workflowVersion ?? 1);
    const action = decision === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, review.status, action, actor);
    if (action === 'approve') assertCanApprove(definition, 'approve', request.submittedBy, actor);
    const [updated] = await tx.db
      .update(permanencyReview)
      .set({
        status: next.to,
        decidedBy: actor.userId,
        decidedAt: tx.now,
        decisionNote: note ?? null,
        version: review.version + 1,
        updatedBy: actor.userId,
        updatedAt: tx.now,
      })
      .where(and(eq(permanencyReview.id, review.id), eq(permanencyReview.version, review.version)))
      .returning();
    if (!updated)
      throw new ConcurrencyConflictError('Someone else changed this review. Reload it and try again.');
    if (action === 'approve') {
      const plan = await this.plans.load(tx, review.planId);
      // A plan replaced or ended while the review waited keeps its own state; the review is kept.
      if (plan.status === 'approved') {
        const saved = await this.plans.save(tx, plan, { lastReviewedOn: review.reviewedOn });
        if (review.remainsAppropriate) {
          const caseNumber = (await loadCase(tx, plan.caseId)).caseNumber;
          await this.plans.restartReviewTimer(
            tx,
            saved,
            caseNumber,
            new Date(`${review.reviewedOn}T12:00:00Z`),
          );
        }
      }
    }
    await tx.audit({
      action: `casework.permanency-review-${action === 'approve' ? 'approved' : 'rejected'}`,
      entityType: SERVICE_CASE_RECORD,
      entityId: review.caseId,
      after: { planId: review.planId, reviewId: review.id, note },
    });
  }
}
