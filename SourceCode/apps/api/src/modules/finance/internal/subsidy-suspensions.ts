import {
  ConcurrencyConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { subsidyAgreement, subsidySuspension } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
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
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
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
import { localDate } from './months.js';
import { SYSTEM_SUSPENSION_REASON } from './subsidy-links.js';
import { SUBSIDY_WORKFLOW_KEYS } from './subsidy-parameters.js';
import { type AgreementRow, refuse, SubsidyRateChecks } from './subsidy-rate-checks.js';
import { effectiveAgreementEnd, type SubsidyProgram } from './subsidy-rates.js';
import {
  isSuspensionChange,
  suspensionEditable,
  suspensionStepStatus,
  suspensionViolations,
} from './subsidy-suspension-facts.js';

export type SuspensionRow = typeof subsidySuspension.$inferSelect;
const FLOW = SUBSIDY_WORKFLOW_KEYS.suspension;
/** The approval kind and subject of a suspension (inbox group "Guardianship and adoption", v6). */
export const SUSPENSION_KIND = 'finance.subsidy-suspension';
/** The guardianship planning step this record backs (`casework.gap-step-order`). */
export const SUSPENSION_STEP = 'suspension';
const PROGRAM_WORD: Record<SubsidyProgram, string> = { guardianship: 'Guardianship', adoption: 'Adoption' };
/** The rules about the end date (the error points at the End date field). */
const END_CODES = new Set([
  'suspension-end-before-start',
  'suspension-end-before-exit',
  'suspension-child-in-care',
]);

/** What the worker enters in "Suspension details" (GAP4-7, GAP4-8). */
export interface SuspensionInput {
  readonly reason: string;
  readonly fromOn: string;
  readonly toOn?: string | null | undefined;
  readonly notes?: string | null | undefined;
}

/**
 * Increment 278 (GAP4-4, GAP4-7…4-12, GAP4-25, GAP4-33…4-36, GAP4-42, GAP4-43; workflow
 * `finance.subsidy-suspension`; Q11): the suspensions of payments of an approved guardianship or
 * adoption subsidy agreement. The system suspension (re-entry into care, increment 272) is created
 * approved; the family worker changes its start back to the placement date, or enters its end once
 * the child is home, and sends it (SUBMIT FOR APPROVAL); a manual suspension is entered with a reason
 * and sent the same way. The case supervisor approves (the requested dates go into force) or denies
 * with a reason (a denied change leaves the approved dates in force). Guards `dates-valid` and
 * `not-ended`. Payments and the placement overlap block read the approved dates only (Q11).
 * Finance and approvals: second human review required.
 */
@Injectable()
export class SubsidySuspensions implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(GAP_STEP_GUARD) private readonly steps: GapStepGuard,
    @Inject(REMOVAL_LISTENER_BINDING) private readonly casework: RemovalListenerBinding,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    readonly checks: SubsidyRateChecks,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: [SUSPENSION_KIND],
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
      // GAP4-11, GAP4-34: the inbox opens the suspension step of the guardianship (or the adoption case).
      link: (recordId, _granted, subject) =>
        subject?.subjectId
          ? `/app/casework/cases/${recordId}/subsidy-suspensions/${subject.subjectId}`
          : undefined,
    });
    this.casework.addGapStepSource?.({
      steps: [SUSPENSION_STEP],
      gapStepStatus: async (tx, g) => {
        const a = await this.checks.agreementFor(tx, g.caseId, g.childPersonId, 'guardianship');
        return a ? suspensionStepStatus(await this.rows(tx, a.id)) : 'not-started';
      },
    });
  }

  /** A manual suspension (GAP4-36: the empty "Suspension details" form), sent for approval at once. */
  create(actor: ActorContext, agreementId: string, input: SuspensionInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const a = await this.agreement(tx, agreementId);
      const ctx = await this.assertCanWork(tx, a, actor, caps);
      if (input.reason === SYSTEM_SUSPENSION_REASON)
        refuse([{ code: 'suspension-reason', message: 'The system enters that reason itself.' }], 'reason');
      const values = await this.checked(tx, a, null, input);
      const { definition, version } = await this.defs.currentWorkflow(tx, FLOW);
      const next = planTransition(definition, definition.initial, 'submit', {
        userId: actor.userId,
        roles: caps,
      });
      const [row] = await tx.db
        .insert(subsidySuspension)
        .values({
          ...values,
          agencyId: actor.agencyId,
          agreementId: a.id,
          source: 'worker',
          status: next.to,
          workflowVersion: version,
          submittedBy: actor.userId,
          submittedAt: tx.now,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await this.send(tx, a, ctx, row!.id, 'Suspension of payments');
      await this.audit(tx, a, 'finance.subsidy-suspension-submitted', {
        suspensionId: row!.id,
        fromOn: values.fromOn,
        toOn: values.toOn,
      });
      return row!;
    });
  }

  /**
   * EDIT → SUBMIT FOR APPROVAL (GAP4-8, GAP4-9, GAP4-33): the worker changes the start or enters the
   * end and sends it. An approved suspension keeps its approved dates in force until the supervisor
   * approves the change (Q11). Guards `not-ended` and `dates-valid`.
   */
  change(actor: ActorContext, id: string, input: SuspensionInput, caps: readonly string[], ver?: number) {
    return this.uow.run(actor, async (tx) => {
      const { a, row } = await this.load(tx, id);
      const ctx = await this.assertCanWork(tx, a, actor, caps);
      assertVersion(row.version, ver, 'suspension');
      if (!suspensionEditable(row))
        throw new InvalidTransitionError(
          row.status === 'review'
            ? 'This suspension is with the supervisor.'
            : 'This suspension has ended and was approved; it cannot be changed. Add a new suspension instead.',
        );
      const system = row.source === 'system';
      if (system ? input.reason !== row.reason : input.reason === SYSTEM_SUSPENSION_REASON)
        refuse(
          [{ code: 'suspension-reason', message: 'The reason of a system suspension stays as it is.' }],
          'reason',
        );
      const values = await this.checked(tx, a, row.id, input);
      if (
        row.status === 'approved' &&
        values.fromOn === row.fromOn &&
        values.toOn === row.toOn &&
        values.reason === row.reason &&
        values.notes === row.notes
      )
        refuse([{ code: 'suspension-unchanged', message: 'Change the suspension before sending it.' }]);
      const definition = await this.defs.workflowAt(tx, FLOW, row.workflowVersion);
      const next = planTransition(definition, row.status, 'submit', { userId: actor.userId, roles: caps });
      const updated = await this.save(tx, row, {
        ...values,
        status: next.to,
        submittedBy: actor.userId,
        submittedAt: tx.now,
      });
      await this.send(
        tx,
        a,
        ctx,
        row.id,
        row.approvedFromOn ? 'Change of a suspension of payments' : 'Suspension of payments',
      );
      await this.audit(tx, a, 'finance.subsidy-suspension-submitted', {
        suspensionId: id,
        fromOn: values.fromOn,
        toOn: values.toOn,
        approvedFromOn: row.approvedFromOn,
        approvedToOn: row.approvedToOn,
      });
      return updated;
    });
  }

  /**
   * The supervisor's decision (GAP4-12, GAP4-35): Approved puts the requested dates in force
   * (payments and the placement overlap block read them); Denied needs a reason. A denied change of
   * an approved suspension goes back to approved with the approved dates (`deny-change`).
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
    const changeOfApproved = isSuspensionChange(row);
    const action = d === 'approve' ? 'approve' : changeOfApproved ? 'deny-change' : 'deny';
    const next = planTransition(definition, row.status, action, actor);
    const decided = { decidedBy: actor.userId, decidedAt: tx.now, decisionNote: note?.trim() || null };
    if (action === 'approve') {
      assertCanApprove(definition, 'approve', r.submittedBy, actor);
      await this.save(tx, row, {
        ...decided,
        status: next.to,
        approvedFromOn: row.fromOn,
        approvedToOn: row.toOn,
      });
    } else {
      if (!decided.decisionNote)
        throw new ValidationError('Give the reason for the denial.', [
          { field: 'note', code: 'REQUIRED', message: 'Enter the reason' },
        ]);
      await this.save(tx, row, {
        ...decided,
        status: next.to,
        ...(changeOfApproved ? { fromOn: row.approvedFromOn!, toOn: row.approvedToOn } : {}),
      });
    }
    await this.audit(
      tx,
      a,
      `finance.subsidy-suspension-${action === 'approve' ? 'approved' : action === 'deny' ? 'denied' : 'change-denied'}`,
      {
        suspensionId: row.id,
        fromOn: action === 'approve' ? row.fromOn : row.approvedFromOn,
        toOn: action === 'approve' ? row.toOn : row.approvedToOn,
        note: decided.decisionNote,
      },
    );
    return {
      toast:
        action === 'approve'
          ? 'Suspension approved.'
          : changeOfApproved
            ? 'Suspension change denied: the approved dates stay in force.'
            : 'Suspension denied and returned to the worker.',
    };
  }

  /** Guard `dates-valid` and the reason code; returns the columns to write. */
  private async checked(tx: Tx, a: AgreementRow, id: string | null, input: SuspensionInput) {
    await assertCodes(tx, this.codes, [
      { field: 'reason', table: 'subsidy-suspension-reason', value: input.reason },
    ]);
    const toOn = input.toOn || null;
    const facts = await this.cases.assistanceFacts(tx, a.caseId, a.childPersonId);
    const tz = await this.calendar.timeZone(tx);
    const last = facts.lastPlacement;
    const violations = suspensionViolations({
      id,
      fromOn: input.fromOn,
      toOn,
      agreementStartOn: a.startOn,
      agreementEndOn: effectiveAgreementEnd(a),
      lastPlacement: last
        ? { startOn: localDate(last.startAt, tz), exitOn: last.endAt ? localDate(last.endAt, tz) : null }
        : null,
      others: await this.rows(tx, a.id),
    });
    if (violations.length) refuse(violations, END_CODES.has(violations[0]!.code) ? 'toOn' : 'fromOn');
    return { reason: input.reason, fromOn: input.fromOn, toOn, notes: input.notes?.trim() || null };
  }

  /** The family worker of the case, with `finance.agreement.use`, on an open case and an approved agreement. */
  private async assertCanWork(
    tx: Tx,
    a: AgreementRow,
    actor: ActorContext,
    caps: readonly string[],
  ): Promise<ServiceCaseContext> {
    const ctx = await this.cases.context(tx, a.caseId);
    if (!caps.includes('finance.agreement.use')) throw new ForbiddenError('You cannot change suspensions.');
    if (ctx.familyWorkerId !== actor.userId)
      throw new ForbiddenError('Only the family worker of this case changes its suspensions.');
    assertNotSealedCase(ctx);
    if (ctx.status !== 'open') throw new InvalidTransitionError('The case is closed.');
    if (a.status !== 'approved')
      throw new InvalidTransitionError('Payments can be suspended once the agreement is approved.');
    // casework.gap-step-order: the guardianship suspension step waits for the approved subsidy rate.
    if (a.program === 'guardianship')
      await this.steps.assertStepOpen(tx, a.caseId, a.childPersonId, SUSPENSION_STEP);
    return ctx;
  }

  /** Inbox, in the video's words: "{Guardianship|Adoption} suspension review · {case}" (GAP4-11, GAP4-34). */
  private async send(tx: Tx, a: AgreementRow, ctx: ServiceCaseContext, id: string, summary: string) {
    await this.approvals.submit(tx, {
      subjectType: SUSPENSION_KIND,
      subjectId: id,
      recordType: SERVICE_CASE_RECORD,
      recordId: a.caseId,
      kind: SUSPENSION_KIND,
      title: `${PROGRAM_WORD[a.program as SubsidyProgram]} suspension review · ${ctx.caseNumber}`,
      summary,
      dueAt: addHours(tx.now, 48),
    });
  }

  rows(tx: Tx, agreementId: string): Promise<SuspensionRow[]> {
    return tx.db
      .select()
      .from(subsidySuspension)
      .where(eq(subsidySuspension.agreementId, agreementId))
      .orderBy(asc(subsidySuspension.fromOn), asc(subsidySuspension.createdAt));
  }

  private async agreement(tx: Tx, id: string): Promise<AgreementRow> {
    const [a] = await tx.db.select().from(subsidyAgreement).where(eq(subsidyAgreement.id, id));
    if (!a) throw new NotFoundError('Subsidy agreement not found');
    return a;
  }

  async load(tx: Tx, id: string): Promise<{ a: AgreementRow; row: SuspensionRow }> {
    const [row] = await tx.db.select().from(subsidySuspension).where(eq(subsidySuspension.id, id));
    if (!row) throw new NotFoundError('Suspension not found');
    return { a: await this.agreement(tx, row.agreementId), row };
  }

  private async save(tx: Tx, current: SuspensionRow, changes: Partial<SuspensionRow>) {
    const [row] = await tx.db
      .update(subsidySuspension)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(subsidySuspension.id, current.id), eq(subsidySuspension.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this suspension. Reload it.');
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
