import { assignableIn } from '../../../common/access-scope.js';
import { serviceCase } from '@ccwis/db';
import { Controller, Get, Inject, Injectable } from '@nestjs/common';
import { count, isNotNull, notInArray, and } from 'drizzle-orm';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission, USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { CurrentActor } from '../../platform/platform.api.js';

const CLOSED = ['closed', 'cancelled'];

/**
 * The family workers a service case can be assigned to, with their open service cases (increment
 * 106; CJAMS assign modal "case load"), fewest first so the supervisor sees who has room.
 */
@Injectable()
export class CaseAssigneesService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  list(actor: ActorContext) {
    return this.uow.run(actor, async (tx) => {
      // Increment 138: only family workers in the assigner's scope (casework.case.assign).
      const workers = assignableIn(
        actor,
        'casework.case.assign',
        await this.users.withCapability(tx, 'casework.case.use'),
      );
      const open = await tx.db
        .select({ workerId: serviceCase.familyWorkerId, n: count() })
        .from(serviceCase)
        .where(and(isNotNull(serviceCase.familyWorkerId), notInArray(serviceCase.status, CLOSED)))
        .groupBy(serviceCase.familyWorkerId);
      const load = new Map(open.map((o) => [o.workerId, Number(o.n)]));
      return workers
        .map((w) => ({ ...w, caseload: load.get(w.id) ?? 0 }))
        .sort((a, b) => a.caseload - b.caseload || a.displayName.localeCompare(b.displayName));
    });
  }
}

@Controller('casework')
export class CaseAssigneesController {
  constructor(private readonly assignees: CaseAssigneesService) {}

  @Get('assignees')
  @RequirePermission('casework.case.assign', 'use')
  list(@CurrentActor() a: ActorContext) {
    return this.assignees.list(a);
  }
}
