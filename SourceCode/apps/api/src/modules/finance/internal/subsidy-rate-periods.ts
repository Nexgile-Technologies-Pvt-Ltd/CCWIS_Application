import {
  ConcurrencyConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { subsidyAgreement, subsidyRatePeriod } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  assertNotSealedCase,
  GAP_STEP_GUARD,
  type GapStepGuard,
  GUARDIANSHIP_ACTIVATION,
  type GuardianshipActivation,
  REMOVAL_LISTENER_BINDING,
  type RemovalListenerBinding,
  SERVICE_CASE_RECORD,
  SERVICE_CASES,
  type ServiceCaseContext,
  type ServiceCases,
} from '../../casework/casework.api.js';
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
import {
  type AgreementRow,
  type RatePeriodInput,
  type RatePeriodRow,
  refuse,
  SubsidyRateChecks,
} from './subsidy-rate-checks.js';
import { isEndEarly, rateStepStatus } from './subsidy-rate-facts.js';
import { SUBSIDY_WORKFLOW_KEYS } from './subsidy-parameters.js';
import { endRatePeriodEarly, type SubsidyProgram, type SubsidyRecordStatus } from './subsidy-rates.js';

export type { AgreementRow, RatePeriodRow } from './subsidy-rate-checks.js';
const FLOW = SUBSIDY_WORKFLOW_KEYS.rate;
/** The approval kind and subject of a rate period (inbox group "Guardianship and adoption", v6). */
export const RATE_KIND = 'finance.subsidy-rate';
/** The guardianship planning step this record backs (`casework.gap-step-order`). */
export const RATE_STEP = 'subsidy-rate';
/** Agreements a rate period may be added to: sent or approved, with a start date (ADP3-39). */
const AGREEMENT_OPEN = ['review', 'approved'] as const;
const PROGRAM_WORD: Record<SubsidyProgram, string> = { guardianship: 'Guardianship', adoption: 'Adoption' };

/**
 * Increment 275 (GAP3-10…3-21, ADP3-35…3-42; workflow `finance.subsidy-rate`): the rate periods of a
 * guardianship or adoption subsidy agreement. The family worker adds a period (begin defaults to the
 * agreement start or the day after the previous period, end to 1 year − 1 day, at most
 * `rate-max-days`), saves it (Incomplete) and sends it (Review); the case supervisor approves (the
 * approval date is the decision date, D6, and the approved end goes into force for payments) or
 * denies it with a reason. Guards: `period-valid` (no overlap, one pending period at a time, inside
 * the agreement), `rate-cap` (Q10: `finance.subsidy-rate-cap`) and, for an early end of an approved
 * period, `end-early-valid`. The guardianship step waits for the closing checklist
 * (`casework.gap-step-order`). Finance and approvals: second human review required.
 */
@Injectable()
export class SubsidyRatePeriods implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(GAP_STEP_GUARD) private readonly steps: GapStepGuard,
    @Inject(REMOVAL_LISTENER_BINDING) private readonly casework: RemovalListenerBinding,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    readonly checks: SubsidyRateChecks,
    @Inject(GUARDIANSHIP_ACTIVATION) private readonly activation: GuardianshipActivation,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: [RATE_KIND],
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
      // GAP3-14, ADP3-39: the inbox opens the rate step of the guardianship or the adoption subsidy.
      link: (recordId, _granted, subject) =>
        subject?.subjectId ? `/app/casework/cases/${recordId}/subsidy-rates/${subject.subjectId}` : undefined,
    });
    this.casework.addGapStepSource?.({
      steps: [RATE_STEP],
      gapStepStatus: async (tx, g) => {
        const a = await this.checks.agreementFor(tx, g.caseId, g.childPersonId, 'guardianship');
        if (!a) return 'not-started';
        const rows = await this.checks.periods(tx, a.id);
        return rateStepStatus(rows.map((p) => ({ ...p, status: p.status as SubsidyRecordStatus })));
      },
    });
  }

  create(actor: ActorContext, agreementId: string, input: RatePeriodInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const a = await this.agreement(tx, agreementId);
      await this.assertCanWork(tx, a, actor, caps);
      const values = await this.checks.checked(tx, a, null, input);
      const { definition, version } = await this.defs.currentWorkflow(tx, FLOW);
      const [row] = await tx.db
        .insert(subsidyRatePeriod)
        .values({
          ...values,
          agencyId: actor.agencyId,
          agreementId: a.id,
          status: definition.initial,
          workflowVersion: version,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await this.audit(tx, a, 'finance.subsidy-rate-saved', { ratePeriodId: row!.id });
      return row!;
    });
  }

  update(actor: ActorContext, id: string, input: RatePeriodInput, caps: readonly string[], ver?: number) {
    return this.uow.run(actor, async (tx) => {
      const { a, row } = await this.load(tx, id);
      await this.assertCanWork(tx, a, actor, caps);
      assertVersion(row.version, ver, 'rate period');
      if (!['incomplete', 'denied'].includes(row.status))
        throw new InvalidTransitionError('This rate period is with the supervisor or already approved.');
      const values = await this.checks.checked(tx, a, row.id, input);
      const updated = await this.save(tx, row, values);
      await this.audit(tx, a, 'finance.subsidy-rate-saved', { ratePeriodId: id });
      return updated;
    });
  }

  /** SUBMIT FOR APPROVAL / SEND FOR APPROVAL (GAP3-12, ADP3-38): guards period-valid and rate-cap. */
  submit(actor: ActorContext, id: string, caps: readonly string[], ver?: number) {
    return this.uow.run(actor, async (tx) => {
      const { a, row } = await this.load(tx, id);
      const ctx = await this.assertCanWork(tx, a, actor, caps);
      assertVersion(row.version, ver, 'rate period');
      const values = await this.checks.checked(tx, a, row.id, row);
      const definition = await this.defs.workflowAt(tx, FLOW, row.workflowVersion);
      const next = planTransition(definition, row.status, 'submit', { userId: actor.userId, roles: caps });
      const updated = await this.save(tx, row, {
        status: next.to,
        capCents: values.capCents,
        capRuleVersion: values.capRuleVersion,
        rateOverride: values.rateOverride,
        submittedBy: actor.userId,
        submittedAt: tx.now,
      });
      await this.send(tx, a, ctx, row.id, 'Subsidy rate period');
      await this.audit(tx, a, 'finance.subsidy-rate-submitted', { ratePeriodId: id });
      return updated;
    });
  }

  /**
   * End early (increment 275; "end early splits"): an approved period gets an earlier end and goes
   * back to the supervisor; the approved end keeps paying until the early end is approved, then the
   * next period may begin the day after it. Guard `end-early-valid`.
   */
  endEarly(
    actor: ActorContext,
    id: string,
    input: { endOn: string; notes?: string | null | undefined },
    caps: readonly string[],
    ver?: number,
  ) {
    return this.uow.run(actor, async (tx) => {
      const { a, row } = await this.load(tx, id);
      const ctx = await this.assertCanWork(tx, a, actor, caps);
      assertVersion(row.version, ver, 'rate period');
      const ended = endRatePeriodEarly(
        {
          id: row.id,
          beginOn: row.beginOn,
          endOn: row.endOn,
          approvedEndOn: row.approvedEndOn,
          status: row.status as SubsidyRecordStatus,
        },
        input.endOn,
      );
      const others = (await this.checks.periods(tx, a.id)).filter((p) => p.id !== row.id);
      const pending = others.some((p) => p.status === 'incomplete' || p.status === 'review');
      const violations = [
        ...ended.violations,
        ...(pending
          ? [
              {
                code: 'rate-period-pending',
                message: 'Another rate period is incomplete or waiting for approval; finish it first.',
              },
            ]
          : []),
      ];
      if (violations.length) refuse(violations, 'endOn');
      const definition = await this.defs.workflowAt(tx, FLOW, row.workflowVersion);
      const next = planTransition(definition, row.status, 'end-early', { userId: actor.userId, roles: caps });
      const updated = await this.save(tx, row, {
        status: next.to,
        endOn: ended.endOn,
        approvedEndOn: ended.approvedEndOn,
        notes: input.notes === undefined ? row.notes : input.notes?.trim() || null,
        submittedBy: actor.userId,
        submittedAt: tx.now,
      });
      await this.send(tx, a, ctx, row.id, 'Early end of a subsidy rate period');
      await this.audit(tx, a, 'finance.subsidy-rate-end-early-submitted', {
        ratePeriodId: id,
        endOn: ended.endOn,
        approvedEndOn: ended.approvedEndOn,
      });
      return updated;
    });
  }

  /**
   * The supervisor's decision (GAP3-15/3-16, ADP3-40): approve sets the approval date (the decision
   * date, D6; kept from the first approval) and puts the requested end in force (`approved_end_on`,
   * read by the payment run of increment 273). Denied needs a reason; denying an early end keeps the
   * period approved with the end in force.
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
    const endEarly = isEndEarly(row);
    const action = d === 'approve' ? 'approve' : endEarly ? 'deny-end-early' : 'deny';
    const next = planTransition(definition, row.status, action, actor);
    const today = await this.calendar.today(tx);
    const decided = { decidedBy: actor.userId, decidedAt: tx.now, decisionNote: note?.trim() || null };
    if (action === 'approve') {
      assertCanApprove(definition, 'approve', r.submittedBy, actor);
      await this.save(tx, row, {
        ...decided,
        status: next.to,
        approvedEndOn: row.endOn,
        approvalOn: row.approvalOn ?? today,
      });
      await this.firstApproved(tx, a, row);
    } else {
      if (!decided.decisionNote)
        throw new ValidationError('Give the reason for the denial.', [
          { field: 'note', code: 'REQUIRED', message: 'Enter the reason' },
        ]);
      await this.save(tx, row, {
        ...decided,
        status: next.to,
        ...(endEarly ? { endOn: row.approvedEndOn ?? row.endOn } : {}),
      });
    }
    await this.audit(
      tx,
      a,
      `finance.subsidy-rate-${action === 'approve' ? 'approved' : action === 'deny' ? 'denied' : 'end-early-denied'}`,
      {
        ratePeriodId: row.id,
        note: decided.decisionNote,
      },
    );
    return {
      toast:
        action === 'approve'
          ? 'Subsidy rate approved.'
          : endEarly
            ? 'Early end denied: the rate period keeps its end date.'
            : 'Subsidy rate denied and returned to the worker.',
    };
  }

  /**
   * Increment 276 (GAP3-18…3-20): the guardianship's first approved rate period makes the
   * guardianship active from the agreement start (`casework.guardianship-activation`), in the
   * approving transaction, so the supervisor is the one who updated the program assignments.
   */
  private async firstApproved(tx: Tx, a: AgreementRow, row: RatePeriodRow): Promise<void> {
    if (a.program !== 'guardianship' || !a.startOn || row.approvalOn) return;
    const others = await this.checks.periods(tx, a.id);
    if (others.some((p) => p.id !== row.id && p.approvalOn)) return;
    await this.activation.activate(tx, {
      caseId: a.caseId,
      childPersonId: a.childPersonId,
      trigger: 'first-rate-approved',
      startOn: a.startOn,
    });
  }

  /** The family worker of the case, with `finance.agreement.use`, on an open case and agreement. */
  private async assertCanWork(
    tx: Tx,
    a: AgreementRow,
    actor: ActorContext,
    caps: readonly string[],
  ): Promise<ServiceCaseContext> {
    const ctx = await this.cases.context(tx, a.caseId);
    if (!caps.includes('finance.agreement.use')) throw new ForbiddenError('You cannot change subsidy rates.');
    if (ctx.familyWorkerId !== actor.userId)
      throw new ForbiddenError('Only the family worker of this case changes its subsidy rates.');
    assertNotSealedCase(ctx);
    if (ctx.status !== 'open') throw new InvalidTransitionError('The case is closed.');
    if (!(AGREEMENT_OPEN as readonly string[]).includes(a.status) || !a.startOn)
      throw new InvalidTransitionError('Send the subsidy agreement with its start date first.');
    // casework.gap-step-order: the guardianship rate step waits for the closing checklist.
    if (a.program === 'guardianship')
      await this.steps.assertStepOpen(tx, a.caseId, a.childPersonId, RATE_STEP);
    return ctx;
  }

  /** Inbox, in the video's words: "{Guardianship|Adoption} agreement rate review · {case}" (GAP3-14, ADP3-39). */
  private async send(tx: Tx, a: AgreementRow, ctx: ServiceCaseContext, id: string, summary: string) {
    await this.approvals.submit(tx, {
      subjectType: RATE_KIND,
      subjectId: id,
      recordType: SERVICE_CASE_RECORD,
      recordId: a.caseId,
      kind: RATE_KIND,
      title: `${PROGRAM_WORD[a.program as SubsidyProgram]} agreement rate review · ${ctx.caseNumber}`,
      summary,
      dueAt: addHours(tx.now, 48),
    });
  }

  private async agreement(tx: Tx, id: string): Promise<AgreementRow> {
    const [a] = await tx.db.select().from(subsidyAgreement).where(eq(subsidyAgreement.id, id));
    if (!a) throw new NotFoundError('Subsidy agreement not found');
    return a;
  }

  async load(tx: Tx, id: string): Promise<{ a: AgreementRow; row: RatePeriodRow }> {
    const [row] = await tx.db.select().from(subsidyRatePeriod).where(eq(subsidyRatePeriod.id, id));
    if (!row) throw new NotFoundError('Rate period not found');
    return { a: await this.agreement(tx, row.agreementId), row };
  }

  private async save(tx: Tx, current: RatePeriodRow, changes: Partial<RatePeriodRow>) {
    const [row] = await tx.db
      .update(subsidyRatePeriod)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(subsidyRatePeriod.id, current.id), eq(subsidyRatePeriod.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this rate period. Reload it.');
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
