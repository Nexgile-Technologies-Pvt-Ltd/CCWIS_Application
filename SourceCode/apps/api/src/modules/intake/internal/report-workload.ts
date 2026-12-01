import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { report } from '@ccwis/db';
import { and, inArray, isNull, notInArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  recordLink,
  WORKLOAD_SOURCES,
  type WorkloadItem,
  type WorkloadRegistry,
  type WorkloadSource,
} from '../../workflow/workflow.api.js';

/** The terminal statuses of every intake workflow (CPS, I&R, RFS, ROA): no longer intake work. */
const CLOSED = ['screened-in', 'screened-out', 'cancelled'];

/**
 * Increment 165 (supervisor workload view): the intake worker's open reports — drafts, returned
 * reports and those waiting for the screening decision — by purpose.
 */
@Injectable()
export class ReportWorkload implements WorkloadSource, OnModuleInit {
  readonly kinds = ['intake'];
  readonly workerCapability = 'intake.report.use';

  constructor(@Inject(WORKLOAD_SOURCES) private readonly registry: WorkloadRegistry) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async openFor(tx: Tx, userIds: readonly string[]): Promise<WorkloadItem[]> {
    if (!userIds.length) return [];
    const rows = await tx.db
      .select({
        id: report.id,
        number: report.reportNumber,
        status: report.status,
        purpose: report.purpose,
        receivedAt: report.receivedAt,
        userId: report.screenerId,
      })
      .from(report)
      .where(
        and(
          inArray(report.screenerId, [...userIds]),
          notInArray(report.status, CLOSED),
          isNull(report.deletedAt),
        ),
      );
    return rows.map((r) => ({
      userId: r.userId,
      kind: 'intake',
      subKind: r.purpose,
      recordId: r.id,
      number: r.number,
      status: r.status,
      openedAt: r.receivedAt.toISOString(),
      link: recordLink('intake.report', r.id),
      move: null,
    }));
  }
}
