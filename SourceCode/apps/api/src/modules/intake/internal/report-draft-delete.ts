import { ConcurrencyConflictError, ForbiddenError, InvalidTransitionError } from '@ccwis/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { TIMERS, type Timers } from '../../workflow/workflow.api.js';
import { INTAKE_EVENTS } from '../intake.api.js';
import { RECORD_TYPE } from './report.service.js';
import { loadReport, saveReport } from './report.store.js';

/**
 * CPS-040 (client defects 2026-11): the worker deletes a draft intake they no longer need, before
 * it is submitted. Only a draft (not one returned by the supervisor, not one sent for approval),
 * only by the worker whose draft it is, with the version last read. The record is kept and marked
 * deleted (it leaves the workload, the lists and search); its open timers stop, and the deletion
 * is in the audit log and published.
 */
@Injectable()
export class ReportDraftDeleteService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(TIMERS) private readonly timers: Timers,
  ) {}

  remove(actor: ActorContext, id: string, expectedVersion: number): Promise<void> {
    return this.uow.run(actor, async (tx) => {
      const row = await loadReport(tx, id);
      if (row.status !== 'draft') throw new InvalidTransitionError('Only a draft intake can be deleted.');
      if (row.screenerId !== actor.userId)
        throw new ForbiddenError('Only the worker whose draft this is can delete it.');
      if (row.version !== expectedVersion)
        throw new ConcurrencyConflictError('Someone else changed this report. Reload it and try again.');
      await saveReport(tx, row, { deletedAt: tx.now });
      await this.timers.cancelAll(tx, id);
      await tx.audit({
        action: 'report.deleted',
        entityType: RECORD_TYPE,
        entityId: id,
        before: { status: row.status, reportNumber: row.reportNumber },
        after: { deleted: true },
      });
      await tx.publish({
        name: INTAKE_EVENTS.reportDeleted,
        aggregateId: id,
        payload: { status: row.status },
      });
    });
  }
}
