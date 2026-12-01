import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { investigation } from '@ccwis/db';
import { and, inArray, isNull, notInArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  recordLink,
  WORKLOAD_SOURCES,
  type WorkloadItem,
  type WorkloadRegistry,
  type WorkloadSource,
} from '../../workflow/workflow.api.js';
import { INVESTIGATION_RECORD } from '../investigation.api.js';

/** As the assignee lists (increment 106): a case in these statuses is no longer worked. */
const CLOSED = ['completed', 'expunged', 'cancelled', 'appeal-decided'];

/**
 * Increment 165 (supervisor workload view; model2 `sup-workload` "CPS IR count", "CPS AR count"): the
 * worker's open CPS cases by response pathway. A case still with the approving supervisor and not yet
 * accepted opens the Assign Case dialog (increment 145); any other open case the Reassign (increment 84).
 */
@Injectable()
export class InvestigationWorkload implements WorkloadSource, OnModuleInit {
  readonly kinds = ['investigation'];
  readonly workerCapability = 'investigation.case.use';

  constructor(@Inject(WORKLOAD_SOURCES) private readonly registry: WorkloadRegistry) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async openFor(tx: Tx, userIds: readonly string[]): Promise<WorkloadItem[]> {
    if (!userIds.length) return [];
    const rows = await tx.db
      .select({
        id: investigation.id,
        number: investigation.caseNumber,
        status: investigation.status,
        pathway: investigation.pathway,
        startedAt: investigation.startedAt,
        acceptedAt: investigation.acceptedAt,
        userId: investigation.workerId,
        supervisorId: investigation.supervisorId,
      })
      .from(investigation)
      .where(
        and(
          inArray(investigation.workerId, [...userIds]),
          notInArray(investigation.status, CLOSED),
          isNull(investigation.deletedAt),
        ),
      );
    return rows.map((r) => ({
      userId: r.userId,
      kind: 'investigation',
      subKind: r.pathway,
      recordId: r.id,
      number: r.number,
      status: r.status,
      openedAt: r.startedAt.toISOString(),
      link: recordLink(INVESTIGATION_RECORD, r.id),
      move: r.userId === r.supervisorId && !r.acceptedAt ? 'assign-investigation' : 'reassign-investigation',
    }));
  }
}
