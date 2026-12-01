import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { placement, serviceCase } from '@ccwis/db';
import { and, eq, inArray, isNull, notInArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  recordLink,
  WORKLOAD_SOURCES,
  type WorkloadItem,
  type WorkloadRegistry,
  type WorkloadSource,
} from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';

/** As the assignee list (increment 106): closed and cancelled cases are not worked. */
const CLOSED = ['closed', 'cancelled'];
/** A placement waiting for approval or approved and not ended is a child in out-of-home care. */
const PLACED = ['submitted', 'approved'];

/**
 * Increment 165 (supervisor workload view; model2 `sup-workload` "Service case count", "Children in
 * out-of-home care"): the family worker's open service cases by program area, and the open
 * placements on them by setting. A placement follows its case: it is moved by reassigning the case.
 */
@Injectable()
export class CaseWorkload implements WorkloadSource, OnModuleInit {
  readonly kinds = ['service-case', 'placement'];
  readonly workerCapability = 'casework.case.use';

  constructor(@Inject(WORKLOAD_SOURCES) private readonly registry: WorkloadRegistry) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async openFor(tx: Tx, userIds: readonly string[]): Promise<WorkloadItem[]> {
    if (!userIds.length) return [];
    const open = and(
      inArray(serviceCase.familyWorkerId, [...userIds]),
      notInArray(serviceCase.status, CLOSED),
      isNull(serviceCase.deletedAt),
    );
    const cases = await tx.db
      .select({
        id: serviceCase.id,
        number: serviceCase.caseNumber,
        status: serviceCase.status,
        programArea: serviceCase.programArea,
        openedAt: serviceCase.openedAt,
        userId: serviceCase.familyWorkerId,
      })
      .from(serviceCase)
      .where(open);
    const placements = await tx.db
      .select({
        id: placement.id,
        caseId: placement.caseId,
        number: serviceCase.caseNumber,
        status: placement.status,
        setting: placement.setting,
        startAt: placement.startAt,
        userId: serviceCase.familyWorkerId,
      })
      .from(placement)
      .innerJoin(serviceCase, eq(serviceCase.id, placement.caseId))
      .where(and(open, inArray(placement.status, PLACED), isNull(placement.endAt)));
    return [
      ...cases.map((c): WorkloadItem => ({
        userId: c.userId!,
        kind: 'service-case',
        subKind: c.programArea,
        recordId: c.id,
        number: c.number,
        status: c.status,
        openedAt: c.openedAt.toISOString(),
        link: recordLink(SERVICE_CASE_RECORD, c.id),
        move: 'reassign-service',
      })),
      ...placements.map((p): WorkloadItem => ({
        userId: p.userId!,
        kind: 'placement',
        subKind: p.setting,
        recordId: p.id,
        number: p.number,
        status: p.status,
        openedAt: p.startAt.toISOString(),
        link: recordLink(SERVICE_CASE_RECORD, p.caseId),
        move: null,
      })),
    ];
  }
}
