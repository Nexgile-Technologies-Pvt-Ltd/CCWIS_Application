import { ForbiddenError, InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import { qaCycle, qaReview } from '@ccwis/db';
import { type FormDefinition, type FormResponse, validateResponse } from '@ccwis/engine-forms';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import {
  type ApprovalDecision,
  APPROVAL_QUEUE,
  APPROVAL_REGISTRY,
  type ApprovalQueue,
  type ApprovalRegistry,
  DEFINITION_READER,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import { QA_REVIEW_RECORD } from '../reporting.api.js';
import {
  type Applicability,
  forCase,
  instrumentItems,
  instrumentOutcomes,
  itemRatings,
  rollUp,
} from './qa-instrument.js';
import {
  type Cycle,
  instrumentOf,
  loadCycle,
  loadReview,
  type Review,
  REVIEW_WORKFLOW,
  reviewWorkflowOf,
  ROLLUP,
  saveReview,
} from './qa-store.js';

/** Who reviews, and who approves (the QA supervisor). */
export const QA_REVIEW_USE = 'reporting.qa-review.use';
export const QA_REVIEW_MANAGE = 'reporting.qa-review.manage';
/** The reviewer saves drafts while the review is in these states. */
const EDITABLE = ['assigned', 'returned'];

/**
 * One sampled case's review (increment 163): the QA lead assigns a reviewer; the reviewer completes
 * the cycle's instrument against the case (read-only access through the cycle's grant), saving
 * drafts, and submits it with an overall outcome; item ratings roll up to outcome ratings
 * (`reporting.qa-outcome-rollup`). A QA supervisor other than the reviewer approves or returns it,
 * on the review page or in the approval inbox (one approval queue, D1-1; 45 CFR 1355.52(d)).
 */
@Injectable()
export class QaReviewWorkService implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: [REVIEW_WORKFLOW],
      decide: async (tx, request, decision, note, actor) => {
        await this.apply(tx, await loadReview(tx, request.subjectId), decision, note, actor);
      },
      // Findings stay within QA until approved: only QA supervisors see these in the inbox.
      visibleTo: (granted) => granted.includes(QA_REVIEW_MANAGE),
    });
  }

  /** The users the lead can assign: those holding the reviewer permission. */
  reviewers(actor: ActorContext) {
    return this.uow.run(actor, async (tx) =>
      (await this.users.withCapability(tx, QA_REVIEW_USE)).map((u) => ({ id: u.id, name: u.displayName })),
    );
  }

  /** The reviews assigned to the user, newest cycle first. */
  mine(actor: ActorContext) {
    return this.uow.run(actor, async (tx) => {
      const rows = await tx.db
        .select({ review: qaReview, cycleName: qaCycle.name, cycleStatus: qaCycle.status })
        .from(qaReview)
        .innerJoin(qaCycle, eq(qaCycle.id, qaReview.cycleId))
        .where(eq(qaReview.reviewerId, actor.userId))
        .orderBy(desc(qaCycle.createdAt), qaReview.caseNumber);
      return rows.map(({ review: r, cycleName, cycleStatus }) => ({
        id: r.id,
        cycleId: r.cycleId,
        cycleName,
        cycleStatus,
        caseId: r.caseId,
        caseNumber: r.caseNumber,
        status: r.status,
        assignedAt: r.assignedAt,
        submittedAt: r.submittedAt,
        decisionNote: r.decisionNote,
      }));
    });
  }

  /** The review with the instrument as it applies to the case, the answers and the ratings. */
  view(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const review = await loadReview(tx, id);
      const cycle = await loadCycle(tx, review.cycleId);
      const instrument = await instrumentOf(tx, this.defs, cycle);
      const applicability = (review.applicability ?? {}) as Record<string, Applicability>;
      const names = await this.users.names(
        tx,
        [review.reviewerId, review.decidedBy].filter((x): x is string => !!x),
      );
      const approval = review.status === 'submitted' ? await this.approvals.pendingFor(tx, id) : null;
      return {
        ...review,
        cycleName: cycle.name,
        cycleStatus: cycle.status,
        periodFrom: cycle.periodFrom,
        periodTo: cycle.periodTo,
        reviewerName: review.reviewerId ? (names[review.reviewerId] ?? null) : null,
        decidedByName: review.decidedBy ? (names[review.decidedBy] ?? null) : null,
        instrument: {
          key: instrument.key,
          version: instrument.version,
          form: forCase(instrument.form, applicability),
        },
        items: instrumentItems(instrument.form).map((i) => ({
          ...i,
          ...(applicability[i.key] ?? { applicable: true, reason: '' }),
        })),
        outcomes: instrumentOutcomes(instrument.form),
        approval: approval ? { id: approval.id, version: approval.version } : null,
        canEdit:
          cycle.status === 'sampled' &&
          review.reviewerId === actor.userId &&
          EDITABLE.includes(review.status),
        canDecide:
          review.status === 'submitted' &&
          caps.includes(QA_REVIEW_MANAGE) &&
          review.reviewerId !== actor.userId,
      };
    });
  }

  /** The lead assigns (or reassigns) a reviewer holding the reviewer permission. */
  assign(actor: ActorContext, id: string, reviewerId: string, expected: number, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const review = await loadReview(tx, id);
      assertVersion(review.version, expected, 'review');
      const cycle = await this.inReview(tx, review);
      const next = planTransition(await reviewWorkflowOf(tx, this.defs, cycle), review.status, 'assign', {
        userId: actor.userId,
        roles: caps,
      });
      if (!(await this.users.withCapability(tx, QA_REVIEW_USE)).some((u) => u.id === reviewerId)) {
        const message = 'Choose a QA reviewer.';
        throw new ValidationError(message, [{ field: 'reviewerId', code: 'INVALID', message }]);
      }
      const saved = await saveReview(tx, review, { status: next.to, reviewerId, assignedAt: tx.now });
      await this.audit(tx, review, 'reporting.qa-review-assigned', { reviewerId });
      return { id, version: saved.version, status: saved.status };
    });
  }

  /** The reviewer saves a draft: answers are checked for type, not yet for completeness. */
  save(actor: ActorContext, id: string, answers: FormResponse, expected: number) {
    return this.uow.run(actor, async (tx) => {
      const { review, form } = await this.editable(tx, actor, id, expected);
      const problems = (await this.validate(tx, form, answers)).filter((p) => p.code !== 'REQUIRED');
      if (problems.length) throw new ValidationError('Check the highlighted answers.', problems);
      const saved = await saveReview(tx, review, { answers });
      await this.audit(tx, review, 'reporting.qa-review-saved', {});
      return { id, version: saved.version, status: saved.status };
    });
  }

  /** The reviewer submits the completed instrument and the overall outcome for approval. */
  submit(
    actor: ActorContext,
    id: string,
    input: { answers: FormResponse; outcome: string },
    expected: number,
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const { review, cycle, form, instrument, applicability } = await this.editable(tx, actor, id, expected);
      const next = planTransition(await reviewWorkflowOf(tx, this.defs, cycle), review.status, 'submit', {
        userId: actor.userId,
        roles: caps,
      });
      await assertCodes(tx, this.codes, [{ field: 'outcome', table: 'qa-outcome', value: input.outcome }]);
      const problems = await this.validate(tx, form, input.answers);
      if (problems.length) throw new ValidationError('Check the highlighted answers.', problems);
      const ratings = itemRatings(instrument.form, applicability, input.answers);
      const outcomes = rollUp(await this.defs.rule(tx, ROLLUP), instrument.key, instrument.form, ratings);
      const responseId = await this.responses.save(tx, {
        formKey: instrument.key,
        formVersion: instrument.version,
        subjectType: QA_REVIEW_RECORD,
        subjectId: review.id,
        answers: input.answers,
      });
      const saved = await saveReview(tx, review, {
        status: next.to,
        answers: input.answers,
        itemRatings: ratings,
        outcomeRatings: outcomes,
        outcome: input.outcome,
        responseId,
        submittedAt: tx.now,
      });
      // The summary says nothing of the findings: they stay within QA until approved.
      await this.approvals.submit(tx, {
        subjectType: QA_REVIEW_RECORD,
        subjectId: review.id,
        recordType: QA_REVIEW_RECORD,
        recordId: review.id,
        kind: REVIEW_WORKFLOW,
        title: `QA review · ${review.caseNumber}`,
        summary: `${cycle.name}: waiting for a QA supervisor`,
        details: { reference: review.caseNumber },
      });
      await this.audit(tx, review, 'reporting.qa-review-submitted', { outcome: input.outcome, outcomes });
      return { id, version: saved.version, status: saved.status };
    });
  }

  /** A QA supervisor decides on the review page; the same queue item closes (PR3: not the reviewer). */
  decide(
    actor: ActorContext,
    id: string,
    input: { decision: ApprovalDecision; note?: string | undefined },
    expected: number,
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const review = await loadReview(tx, id);
      assertVersion(review.version, expected, 'review');
      if (!caps.includes(QA_REVIEW_MANAGE))
        throw new ForbiddenError('Only a QA supervisor decides a review.');
      await this.approvals.resolve(tx, id, input.decision, input.note, caps);
      const saved = await this.apply(tx, review, input.decision, input.note, {
        userId: actor.userId,
        roles: caps,
      });
      return { id, version: saved.version, status: saved.status };
    });
  }

  private async apply(
    tx: Tx,
    review: Review,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ): Promise<Review> {
    const definition = await reviewWorkflowOf(tx, this.defs, await loadCycle(tx, review.cycleId));
    const action = decision === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, review.status, action, actor);
    if (action === 'approve') assertCanApprove(definition, 'approve', review.reviewerId ?? '', actor);
    const saved = await saveReview(tx, review, {
      status: next.to,
      decidedBy: actor.userId,
      decidedAt: tx.now,
      decisionNote: note?.trim() || null,
      completedAt: action === 'approve' ? tx.now : null,
    });
    await this.audit(tx, review, `reporting.qa-review-${action === 'approve' ? 'approved' : 'returned'}`, {
      note,
    });
    return saved;
  }

  private async inReview(tx: Tx, review: Review): Promise<Cycle> {
    const cycle = await loadCycle(tx, review.cycleId);
    if (cycle.status !== 'sampled') throw new InvalidTransitionError('The cycle is not in review.');
    return cycle;
  }

  /** The review the actor may change now: assigned to them, in an open cycle, not yet submitted. */
  private async editable(tx: Tx, actor: ActorContext, id: string, expected: number) {
    const review = await loadReview(tx, id);
    assertVersion(review.version, expected, 'review');
    const cycle = await this.inReview(tx, review);
    if (review.reviewerId !== actor.userId)
      throw new ForbiddenError('This review is assigned to another reviewer.');
    if (!EDITABLE.includes(review.status))
      throw new InvalidTransitionError('This review has been submitted and cannot be changed.');
    const instrument = await instrumentOf(tx, this.defs, cycle);
    const applicability = (review.applicability ?? {}) as Record<string, Applicability>;
    return { review, cycle, instrument, applicability, form: forCase(instrument.form, applicability) };
  }

  private async validate(tx: Tx, form: FormDefinition, answers: FormResponse) {
    const options = new Map<string, string[]>();
    for (const f of form.sections.flatMap((s) => s.fields))
      if (f.codeTable && !options.has(f.codeTable))
        options.set(f.codeTable, await this.codes.keys(tx, f.codeTable));
    return validateResponse(form, answers, (t) => options.get(t) ?? []);
  }

  private audit(tx: Tx, review: Review, action: string, after: Record<string, unknown>) {
    return tx.audit({
      action,
      entityType: QA_REVIEW_RECORD,
      entityId: review.id,
      after: { cycleId: review.cycleId, caseNumber: review.caseNumber, ...after },
    });
  }
}
