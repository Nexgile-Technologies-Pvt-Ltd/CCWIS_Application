import {
  ConcurrencyConflictError,
  type ErrorDetail,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { subsidyAgreement, subsidyAnnualReview } from '@ccwis/db';
import { codeTables, type FormDefinition, type FormResponse, validateResponse } from '@ccwis/engine-forms';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  assertNotSealedCase,
  GAP_STEP_GUARD,
  type GapStepGuard,
  REMOVAL_LISTENER_BINDING,
  type RemovalListenerBinding,
  SERVICE_CASE_RECORD,
  SERVICE_CASES,
  type ServiceCaseContext,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  addHours,
  APPROVAL_QUEUE,
  APPROVAL_REGISTRY,
  type ApprovalDecision,
  type ApprovalOutcome,
  type ApprovalQueue,
  type ApprovalRegistry,
  DEFINITION_READER,
  type DefinitionReader,
  type PendingApproval,
} from '../../workflow/workflow.api.js';
import { mergeSignatures, type Signer, type SignatureInput } from './subsidy-agreement-rules.js';
import { SUBSIDY_WORKFLOW_KEYS } from './subsidy-parameters.js';
import { OPEN_REVIEW, REVIEW_FORMS, reviewProblems, reviewStepStatus } from './subsidy-review-rules.js';
import { type ReviewRow, SubsidyReviewSchedule } from './subsidy-review-schedule.js';
import type { SubsidyProgram } from './subsidy-rates.js';

type AgreementRow = typeof subsidyAgreement.$inferSelect;
export type { ReviewRow } from './subsidy-review-schedule.js';
const FLOW = SUBSIDY_WORKFLOW_KEYS.review;
/** The approval kind and subject of an annual review (inbox group "Guardianship and adoption", v6). */
export const REVIEW_KIND = 'finance.subsidy-review';
/** The guardianship planning step this record backs (`casework.gap-step-order`). */
export const REVIEW_STEP = 'annual-review';
const EDITABLE = ['incomplete', 'denied'] as const;
const PROGRAM_WORD: Record<SubsidyProgram, string> = { guardianship: 'Guardianship', adoption: 'Adoption' };
/** Who signs first, in the guard's messages (GAP4-38 "Primary Caregiver Sign Date"). */
const PRIMARY: Record<SubsidyProgram, string> = { guardianship: 'caregiver', adoption: 'adoptive parent' };

/** What the worker enters on the annual review form (GAP4-38). */
export interface ReviewInput {
  readonly reviewOn: string;
  readonly answers?: FormResponse | undefined;
  readonly completed?: boolean | undefined;
  readonly signer1SignedOn?: string | null | undefined;
  readonly signer2SignedOn?: string | null | undefined;
  readonly directorSignedOn?: string | null | undefined;
  readonly signatures?: Partial<Record<Signer, SignatureInput | null>> | undefined;
}

/**
 * Increment 277 (GAP3-22, GAP4-37…4-41, ADP4-38; Q7; workflow `finance.subsidy-review`): the annual
 * reviews of an approved guardianship or adoption subsidy agreement. The family worker adds a review
 * (review date, the program's ten Yes/No questions, "Completed", the three signature dates and
 * optional signatures), saves it (Incomplete) and sends it (Review; guard `answers-complete`); the
 * case supervisor approves it ("Annual review approved successfully.") or denies it with a reason.
 * An approved review is view only. Approval satisfies the review timer and starts the next one.
 * Guardianship reviews wait for an approved subsidy rate (`casework.gap-step-order`). Approvals:
 * second human review required.
 */
@Injectable()
export class SubsidyAnnualReviews implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    readonly schedule: SubsidyReviewSchedule,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(GAP_STEP_GUARD) private readonly steps: GapStepGuard,
    @Inject(REMOVAL_LISTENER_BINDING) private readonly casework: RemovalListenerBinding,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: [REVIEW_KIND],
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
      // GAP4-39: the inbox opens the guardianship planning page on the Annual review step (the
      // adoption case's Annual reviews tab for an adoption review), through the review's link.
      link: (recordId, _granted, subject) => {
        const gid = subject?.details?.['guardianshipId'];
        if (gid) return `/app/casework/cases/${recordId}/guardianship/${gid}/${REVIEW_STEP}`;
        return subject?.subjectId
          ? `/app/casework/cases/${recordId}/annual-reviews/${subject.subjectId}`
          : undefined;
      },
    });
    this.casework.addGapStepSource?.({
      steps: [REVIEW_STEP],
      gapStepStatus: async (tx, g) => {
        const [a] = await tx.db
          .select({ id: subsidyAgreement.id })
          .from(subsidyAgreement)
          .where(
            and(
              eq(subsidyAgreement.caseId, g.caseId),
              eq(subsidyAgreement.childPersonId, g.childPersonId),
              eq(subsidyAgreement.program, 'guardianship'),
              inArray(subsidyAgreement.status, ['approved', 'ended']),
            ),
          );
        if (!a) return 'not-started';
        return reviewStepStatus(await this.schedule.reviews(tx, a.id));
      },
    });
  }

  /** The review form of the agreement's program (Q7), with its version. */
  form(tx: Tx, program: SubsidyProgram): Promise<{ definition: FormDefinition; version: number }> {
    return this.defs.form(tx, REVIEW_FORMS[program]);
  }

  /** The form version a saved review was answered on. */
  formAt(tx: Tx, key: string, version: number): Promise<FormDefinition> {
    return this.defs.formAt(tx, key, version);
  }

  create(actor: ActorContext, agreementId: string, input: ReviewInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const a = await this.agreement(tx, agreementId);
      await this.assertCanWork(tx, a, actor, caps);
      const open = (await this.schedule.reviews(tx, a.id)).some((r) =>
        (OPEN_REVIEW as readonly string[]).includes(r.status),
      );
      if (open)
        throw new InvalidTransitionError(
          'An annual review is incomplete, waiting for approval or denied; finish it first.',
        );
      const { definition, version } = await this.defs.currentWorkflow(tx, FLOW);
      const form = await this.form(tx, a.program as SubsidyProgram);
      const values = await this.checked(tx, a, form.definition, input, {});
      const [row] = await tx.db
        .insert(subsidyAnnualReview)
        .values({
          ...values,
          agencyId: actor.agencyId,
          agreementId: a.id,
          formKey: form.definition.key,
          formVersion: form.version,
          status: definition.initial,
          workflowVersion: version,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await this.audit(tx, a, 'finance.subsidy-review-saved', { reviewId: row!.id });
      return row!;
    });
  }

  update(actor: ActorContext, id: string, input: ReviewInput, caps: readonly string[], ver?: number) {
    return this.uow.run(actor, async (tx) => {
      const { a, row } = await this.load(tx, id);
      await this.assertCanWork(tx, a, actor, caps);
      assertVersion(row.version, ver, 'annual review');
      assertEditable(row);
      const definition = await this.defs.formAt(tx, row.formKey, row.formVersion);
      const values = await this.checked(tx, a, definition, input, row.signatures);
      const updated = await this.save(tx, row, values);
      await this.audit(tx, a, 'finance.subsidy-review-saved', { reviewId: id });
      return updated;
    });
  }

  /** SAVE (GAP4-38): "Annual review submitted for supervisor approval"; guard `answers-complete`. */
  submit(actor: ActorContext, id: string, caps: readonly string[], ver?: number) {
    return this.uow.run(actor, async (tx) => {
      const { a, row } = await this.load(tx, id);
      const ctx = await this.assertCanWork(tx, a, actor, caps);
      assertVersion(row.version, ver, 'annual review');
      assertEditable(row);
      const problems = await this.problems(tx, a, row);
      if (problems.length)
        throw new ValidationError('Answer every question and enter the signature dates first.', problems);
      const definition = await this.defs.workflowAt(tx, FLOW, row.workflowVersion);
      const next = planTransition(
        definition,
        row.status,
        'submit',
        { userId: actor.userId, roles: caps },
        (g) => g !== 'answers-complete' || problems.length === 0,
      );
      const updated = await this.save(tx, row, {
        status: next.to,
        submittedBy: actor.userId,
        submittedAt: tx.now,
      });
      const gid = (await this.cases.assistanceFacts(tx, a.caseId, a.childPersonId)).guardianship?.id;
      const word = PROGRAM_WORD[a.program as SubsidyProgram];
      await this.approvals.submit(tx, {
        subjectType: REVIEW_KIND,
        subjectId: row.id,
        recordType: SERVICE_CASE_RECORD,
        recordId: a.caseId,
        kind: REVIEW_KIND,
        // GAP4-39: the inbox event "Guardianship Annual Review" (adoption: "Adoption annual review").
        title: `${word} annual review · ${ctx.caseNumber}`,
        summary: `${word} annual review of ${row.reviewOn}`,
        dueAt: addHours(tx.now, 72),
        details: {
          comments: `${word} annual review submitted for supervisor approval`,
          ...(a.program === 'guardianship' && gid ? { guardianshipId: gid } : {}),
        },
      });
      await this.audit(tx, a, 'finance.subsidy-review-submitted', { reviewId: id });
      return updated;
    });
  }

  /** Every `answers-complete` problem of a saved review. */
  async problems(tx: Tx, a: AgreementRow, row: ReviewRow): Promise<ErrorDetail[]> {
    const definition = await this.defs.formAt(tx, row.formKey, row.formVersion);
    return reviewProblems(
      row,
      await this.answerProblems(tx, definition, row.answers as FormResponse),
      PRIMARY[a.program as SubsidyProgram],
    );
  }

  /**
   * GAP4-40: the supervisor's Approved / Denied. Approval satisfies the review timer and starts the
   * next anniversary's; Denied needs the reason and returns the review to the worker.
   */
  private async decide(
    tx: Tx,
    r: PendingApproval,
    d: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ): Promise<ApprovalOutcome> {
    const { a, row } = await this.load(tx, r.subjectId);
    const definition = await this.defs.workflowAt(tx, FLOW, row.workflowVersion);
    const action = d === 'approve' ? 'approve' : 'deny';
    const reason = note?.trim() || null;
    if (action === 'deny' && !reason)
      throw new ValidationError('Give the reason for the denial.', [
        { field: 'note', code: 'REQUIRED', message: 'Enter the reason' },
      ]);
    const next = planTransition(definition, row.status, action, actor);
    if (action === 'approve') assertCanApprove(definition, 'approve', r.submittedBy, actor);
    await this.save(tx, row, {
      status: next.to,
      decidedBy: actor.userId,
      decidedAt: tx.now,
      decisionNote: reason,
    });
    if (action === 'approve') await this.schedule.reschedule(tx, a.id);
    await this.audit(tx, a, `finance.subsidy-review-${next.to}`, { reviewId: row.id, note: reason });
    return {
      toast:
        action === 'approve'
          ? 'Annual review approved successfully.'
          : 'Annual review denied and returned to the worker.',
    };
  }

  /** Validates what can be checked on a draft; the missing answers wait for the submit guard. */
  private async checked(
    tx: Tx,
    a: AgreementRow,
    form: FormDefinition,
    input: ReviewInput,
    current: ReviewRow['signatures'],
  ) {
    const today = await this.calendar.today(tx);
    const details: ErrorDetail[] = [];
    for (const f of ['signer1SignedOn', 'signer2SignedOn', 'directorSignedOn'] as const)
      if ((input[f] ?? '') > today)
        details.push({ field: f, code: 'IN_FUTURE', message: 'The date cannot be in the future.' });
    if (a.startOn && input.reviewOn < a.startOn)
      details.push({
        field: 'reviewOn',
        code: 'BEFORE_START',
        message: 'The review date cannot be before the agreement start.',
      });
    const answers = input.answers ?? {};
    const known = new Set(form.sections.flatMap((s) => s.fields.map((f) => f.key)));
    for (const k of Object.keys(answers).filter((x) => !known.has(x)))
      details.push({ field: `answers.${k}`, code: 'UNKNOWN', message: 'Not a question of the review.' });
    for (const p of (await this.answerProblems(tx, form, answers)).filter((x) => x.code !== 'REQUIRED'))
      details.push({ ...p, field: `answers.${p.field}` });
    const merged = mergeSignatures(current, input.signatures, tx.now.toISOString(), tx.actor.userId);
    details.push(...merged.problems);
    if (details.length) throw new ValidationError('Check the highlighted fields.', details);
    return {
      reviewOn: input.reviewOn,
      answers: { ...answers },
      completed: input.completed ?? false,
      signer1SignedOn: input.signer1SignedOn ?? null,
      signer2SignedOn: input.signer2SignedOn ?? null,
      directorSignedOn: input.directorSignedOn ?? null,
      signatures: merged.signatures,
    };
  }

  private async answerProblems(tx: Tx, form: FormDefinition, answers: FormResponse) {
    const options = new Map<string, string[]>();
    for (const t of codeTables(form)) options.set(t, await this.codes.keys(tx, t));
    return validateResponse(form, answers, (t) => options.get(t) ?? []);
  }

  /** The family worker of the case, with `finance.agreement.use`, on an open case and approved agreement. */
  private async assertCanWork(
    tx: Tx,
    a: AgreementRow,
    actor: ActorContext,
    caps: readonly string[],
  ): Promise<ServiceCaseContext> {
    const ctx = await this.cases.context(tx, a.caseId);
    if (!caps.includes('finance.agreement.use'))
      throw new ForbiddenError('You cannot change annual reviews.');
    if (ctx.familyWorkerId !== actor.userId)
      throw new ForbiddenError('Only the family worker of this case changes its annual reviews.');
    assertNotSealedCase(ctx);
    if (ctx.status !== 'open') throw new InvalidTransitionError('The case is closed.');
    if (a.status !== 'approved')
      throw new InvalidTransitionError('The subsidy agreement must be approved first.');
    // casework.gap-step-order: the guardianship annual review waits for an approved subsidy rate.
    if (a.program === 'guardianship')
      await this.steps.assertStepOpen(tx, a.caseId, a.childPersonId, REVIEW_STEP);
    return ctx;
  }

  async agreement(tx: Tx, id: string): Promise<AgreementRow> {
    const [a] = await tx.db.select().from(subsidyAgreement).where(eq(subsidyAgreement.id, id));
    if (!a) throw new NotFoundError('Subsidy agreement not found');
    return a;
  }

  async load(tx: Tx, id: string): Promise<{ a: AgreementRow; row: ReviewRow }> {
    const [row] = await tx.db.select().from(subsidyAnnualReview).where(eq(subsidyAnnualReview.id, id));
    if (!row) throw new NotFoundError('Annual review not found');
    return { a: await this.agreement(tx, row.agreementId), row };
  }

  private async save(tx: Tx, current: ReviewRow, changes: Partial<ReviewRow>) {
    const [row] = await tx.db
      .update(subsidyAnnualReview)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(subsidyAnnualReview.id, current.id), eq(subsidyAnnualReview.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this annual review. Reload it.');
    return row;
  }

  private audit(tx: Tx, a: AgreementRow, action: string, after: Record<string, unknown>) {
    return tx.audit({
      action,
      entityType: SERVICE_CASE_RECORD,
      entityId: a.caseId,
      after: { agreementId: a.id, program: a.program, ...after },
    });
  }
}

/** GAP4-41: an approved review is view only; one with the supervisor waits for the decision. */
function assertEditable(row: ReviewRow): void {
  if ((EDITABLE as readonly string[]).includes(row.status)) return;
  throw new InvalidTransitionError(
    row.status === 'approved'
      ? 'An approved annual review is view only.'
      : 'This annual review is with the supervisor.',
  );
}
