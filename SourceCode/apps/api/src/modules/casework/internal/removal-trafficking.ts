import { InvalidTransitionError } from '@ccwis/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertFamilyWorker, loadCase } from './casework.store.js';
import { fieldError, loadRemoval, saveRemoval } from './removal.store.js';

export interface TraffickingInput {
  readonly before: 'yes' | 'no' | null;
  readonly beforeReportedOn?: string | null | undefined;
  readonly inCare: 'yes' | 'no' | null;
  readonly inCareReportDates?: readonly string[] | undefined;
}

/**
 * Sex trafficking of a child in care (45 CFR 1355.44(d)(5)–(d)(6); section 471(a)(9)(C) of the Act;
 * increment 34): whether the child was a victim before entering care or during this episode, and the
 * dates the agency reported it to law enforcement for the NCIC database.
 */
@Injectable()
export class RemovalTrafficking {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  save(
    actor: ActorContext,
    removalId: string,
    input: TraffickingInput,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.uow.run(actor, async (tx) => {
      const removal = await loadRemoval(tx, removalId);
      assertFamilyWorker(await loadCase(tx, removal.caseId), actor.userId, caps);
      if (removal.status === 'ended') throw new InvalidTransitionError('The child has exited care.');
      assertVersion(removal.version, expected, 'removal');
      const today = await this.calendar.today(tx);
      const dates = input.inCare === 'yes' ? [...new Set(input.inCareReportDates ?? [])].sort() : [];
      const before = input.before === 'yes' ? (input.beforeReportedOn ?? null) : null;
      for (const d of [...dates, ...(before ? [before] : [])])
        if (d > today) throw fieldError('reportedOn', 'IN_FUTURE', 'A report date cannot be in the future.');
      // Increment 132: compare-and-swap on the removal's version (it was a blind update before).
      const row = await saveRemoval(tx, removal, {
        traffickingBefore: input.before,
        traffickingBeforeReportedOn: before,
        traffickingInCare: input.inCare,
        traffickingInCareReportDates: dates,
      });
      // The audit records that the facts changed, not the answers (sensitive).
      await tx.audit({
        action: 'casework.trafficking-recorded',
        entityType: SERVICE_CASE_RECORD,
        entityId: removal.caseId,
        after: { removalId },
      });
      return row;
    });
  }
}
