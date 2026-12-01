import { Inject, Injectable } from '@nestjs/common';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCanReadCase, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { APPROVAL_QUEUE, type ApprovalQueue } from '../../workflow/workflow.api.js';
import { SYSTEM_SUSPENSION_REASON } from './subsidy-links.js';
import { effectiveAgreementEnd, type SubsidyProgram } from './subsidy-rates.js';
import { isSuspensionChange, suspensionEditable, suspensionRail } from './subsidy-suspension-facts.js';
import { SubsidySuspensions, type SuspensionRow } from './subsidy-suspensions.js';

/** Supervisors and payment staff may read the suspensions of cases they oversee (as the Payments tab). */
const OVERSIGHT = ['finance.agreement.approve', 'finance.payment.read'];

/**
 * Increment 278 (GAP4-7…4-12, GAP4-25, GAP4-33…4-36): the suspensions of a child's guardianship or
 * adoption agreement as the Suspension step (guardianship) and the Suspension of payments tab
 * (adoption case, increment 284) show them: the grid (reason, start, end, notes, status, Edit while
 * the suspension may change), the supervisor's decision handle, why a new one cannot be added, and
 * the rail facts (payments paused now and for how many days, or from a later day; the change waiting).
 */
@Injectable()
export class SubsidySuspensionView {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly suspensions: SubsidySuspensions,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  forCase(
    actor: ActorContext,
    caseId: string,
    childPersonId: string,
    program: SubsidyProgram,
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.cases.context(tx, caseId);
      assertCanReadCase(ctx, actor, caps, {
        oversight: OVERSIGHT,
        granted: await this.cases.hasReadGrant(tx, caseId, caps),
      });
      const a = await this.suspensions.checks.agreementFor(tx, caseId, childPersonId, program);
      const canWork =
        ctx.familyWorkerId === actor.userId &&
        caps.includes('finance.agreement.use') &&
        ctx.status === 'open' &&
        !ctx.sealed &&
        a?.status === 'approved';
      const base = {
        caseId,
        caseNumber: ctx.caseNumber,
        childPersonId,
        program,
        canWork,
        systemReason: SYSTEM_SUSPENSION_REASON,
      };
      if (!a) return { ...base, agreement: null, suspensions: [], addBlockedReason: null, rail: null };
      const rows = await this.suspensions.rows(tx, a.id);
      const today = await this.calendar.today(tx);
      return {
        ...base,
        agreement: { id: a.id, status: a.status, startOn: a.startOn, endOn: effectiveAgreementEnd(a) },
        suspensions: await Promise.all(rows.map((r) => this.row(tx, actor, r, caps))),
        addBlockedReason:
          a.status === 'approved' ? null : 'Payments can be suspended once the agreement is approved.',
        rail: suspensionRail(today, rows),
      };
    });
  }

  /** The deep link's facts: which case, child and program a suspension belongs to. */
  locate(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const { a } = await this.suspensions.load(tx, id);
      const ctx = await this.cases.context(tx, a.caseId);
      assertCanReadCase(ctx, actor, caps, {
        oversight: OVERSIGHT,
        granted: await this.cases.hasReadGrant(tx, a.caseId, caps),
      });
      return { id, agreementId: a.id, caseId: a.caseId, childPersonId: a.childPersonId, program: a.program };
    });
  }

  private async row(tx: Tx, actor: ActorContext, r: SuspensionRow, caps: readonly string[]) {
    const pending = r.status === 'review' ? await this.approvals.pendingFor(tx, r.id) : null;
    const mayDecide =
      pending !== null &&
      caps.includes('casework.case.approve') &&
      pending.submittedBy !== actor.userId &&
      (!pending.assignedTo || pending.assignedTo === actor.userId);
    return {
      id: r.id,
      version: r.version,
      status: r.status,
      source: r.source,
      reason: r.reason,
      fromOn: r.fromOn,
      toOn: r.toOn,
      approvedFromOn: r.approvedFromOn,
      approvedToOn: r.approvedToOn,
      notes: r.notes,
      change: isSuspensionChange(r),
      editable: suspensionEditable(r),
      decisionNote: r.decisionNote,
      submittedAt: r.submittedAt ? r.submittedAt.toISOString() : null,
      decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
      approval: mayDecide ? { id: pending.id, version: pending.version } : null,
    };
  }
}
