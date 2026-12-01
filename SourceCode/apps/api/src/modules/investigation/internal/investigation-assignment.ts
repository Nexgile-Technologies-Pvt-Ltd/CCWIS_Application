import { assignableIn } from '../../../common/access-scope.js';
import { InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import { Body, Controller, Get, Inject, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { investigation } from '@ccwis/db';
import { count, notInArray } from 'drizzle-orm';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { CASE_ASSIGNMENTS, type CaseAssignments } from '../../workflow/workflow.api.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { TIMERS, type Timers } from '../../workflow/workflow.api.js';
import { INVESTIGATION_RECORD } from '../investigation.api.js';
import { assertCanSee, loadInvestigation, saveInvestigation } from './investigation.store.js';

const CLOSED = ['completed', 'expunged', 'cancelled', 'appeal-decided'];

/**
 * Who works a CPS-IR or CPS-AR case (increment 84; CJAMS "Screen In": a worker with family
 * responsibility, or the approving supervisor when none is chosen). Supervisors reassign an open
 * case to a caseworker or a supervisor; the case's timers follow the new worker. Audited.
 */
@Injectable()
export class InvestigationAssignment {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(CASE_ASSIGNMENTS) private readonly assignments: CaseAssignments,
  ) {}

  /** The people a case can be assigned to: caseworkers, then supervisors, each once. */
  assignees(actor: ActorContext) {
    return this.uow.run(actor, async (tx) => {
      // Increment 138: only people in the assigner's scope (investigation.case.assign).
      const scoped = <T extends { id: string; homeUnitId?: string | null }>(users: T[]) =>
        assignableIn(actor, 'investigation.case.assign', users);
      const supervisors = scoped(await this.users.withCapability(tx, 'investigation.case.approve'));
      // Increment 118: supervisors may also work a case they kept, so they are listed as supervisors.
      const isSupervisor = new Set(supervisors.map((s) => s.id));
      const workers = scoped(await this.users.withCapability(tx, 'investigation.case.use')).filter(
        (w) => !isSupervisor.has(w.id),
      );
      // Increment 106 (CJAMS assign modal "case load"): each person's open CPS cases.
      const open = await tx.db
        .select({ workerId: investigation.workerId, n: count() })
        .from(investigation)
        .where(notInArray(investigation.status, CLOSED))
        .groupBy(investigation.workerId);
      const load = new Map(open.map((o) => [o.workerId, Number(o.n)]));
      return [
        ...workers.map((w) => ({ ...w, role: 'Caseworker', caseload: load.get(w.id) ?? 0 })),
        ...supervisors.map((s) => ({ ...s, role: 'Supervisor', caseload: load.get(s.id) ?? 0 })),
      ];
    });
  }

  reassign(actor: ActorContext, id: string, workerId: string, note: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadInvestigation(tx, id);
      assertCanSee(row, actor, caps);
      if (CLOSED.includes(row.status)) throw new InvalidTransitionError('A closed case is not reassigned.');
      if (workerId === row.workerId) {
        const message = 'The case is already assigned to this person.';
        throw new ValidationError(message, [{ field: 'workerId', code: 'SAME', message }]);
      }
      const allowed = assignableIn(actor, 'investigation.case.assign', [
        ...(await this.users.withCapability(tx, 'investigation.case.use')),
        ...(await this.users.withCapability(tx, 'investigation.case.approve')),
      ]);
      if (!allowed.some((u) => u.id === workerId)) {
        const message = 'Choose a caseworker or a supervisor.';
        throw new ValidationError(message, [{ field: 'workerId', code: 'INVALID', message }]);
      }
      // Increment 133 (F1): the case moves to the new worker's team.
      const updated = await saveInvestigation(tx, row, {
        workerId,
        orgUnitId: await this.users.homeUnit(tx, workerId),
      });
      await this.timers.reassign(tx, id, workerId);
      // Increment 120: the previous worker's assignment ends (reassigned) and the new one starts.
      await this.assignments.assign(tx, {
        recordType: 'investigation.case',
        recordId: id,
        userId: workerId,
        responsibility: 'primary',
      });
      await tx.audit({
        action: 'investigation.reassigned',
        entityType: INVESTIGATION_RECORD,
        entityId: id,
        before: { workerId: row.workerId },
        after: { workerId, note: note.trim() },
      });
      return updated;
    });
  }
}

const AssignBody = z.object({ workerId: z.string().uuid(), note: z.string().trim().min(5).max(2000) });

/** Reassigning CPS-IR and CPS-AR cases (increment 84). */
@Controller('investigation/cases')
export class InvestigationAssignmentController {
  constructor(private readonly assignment: InvestigationAssignment) {}

  @Get('assignees')
  @RequirePermission('investigation.case.read', 'read')
  assignees(@CurrentActor() a: ActorContext) {
    return this.assignment.assignees(a);
  }

  @Post(':id/reassign')
  @RequirePermission('investigation.case.assign', 'use')
  reassign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const body = parseBody(AssignBody, b);
    return this.assignment.reassign(a, id, body.workerId, body.note, capabilitiesOf(p.permissions));
  }
}
