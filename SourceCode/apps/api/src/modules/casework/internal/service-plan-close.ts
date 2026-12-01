import { InvalidTransitionError } from '@ccwis/contracts';
import { servicePlan } from '@ccwis/db';
import { Controller, Inject, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import {
  CurrentActor,
  CurrentPrincipal,
  type Principal,
  TENANT_CALENDAR,
  type TenantCalendar,
} from '../../platform/platform.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertFamilyWorker, loadCase, loadPlan, plans } from './casework.store.js';
import { mayClosePlan, seriesKey, versionsOfSeries } from './service-plans-facts.js';

/**
 * Demo validation video 3 (matrix rows C-296 and D-28; frame f0112): the plan card's Delete, Import
 * and Close Plan are three actions. Close Plan ends an approved, still running plan today: its end
 * date becomes the agency's today, so the plan counts as closed (`isClosedPlan`), the SELECT PLAN
 * grid shows it ended and a later plan can import its goals. Only the family worker of the open case
 * closes a plan; a plan with an open draft or rejected version is refused until that version is
 * deleted or decided.
 */
@Injectable()
export class ServicePlanCloseService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  closePlan(actor: ActorContext, planId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const plan = await loadPlan(tx, planId);
      const row = await loadCase(tx, plan.caseId);
      assertFamilyWorker(row, actor.userId, caps);
      const series = versionsOfSeries(await plans(tx, row.id), seriesKey(plan));
      const today = await this.calendar.today(tx);
      if (!mayClosePlan(series, today))
        throw new InvalidTransitionError(
          'Only an approved plan that is still running can be closed. Delete or send an open version first.',
        );
      const latest = series[0]!;
      await tx.db
        .update(servicePlan)
        .set({ endOn: today, version: latest.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
        .where(and(eq(servicePlan.id, latest.id), eq(servicePlan.version, latest.version)));
      await tx.audit({
        action: 'casework.plan-closed',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.id,
        after: { planId: latest.id, seriesId: seriesKey(plan), endOn: today, previousEndOn: latest.endOn },
      });
      return { id: latest.id, endOn: today };
    });
  }
}

@Controller('casework')
export class ServicePlanCloseController {
  constructor(private readonly service: ServicePlanCloseService) {}

  @Post('plans/:planId/close')
  @RequirePermission('casework.case.use', 'use')
  closePlan(
    @Param('planId', ParseUUIDPipe) planId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.closePlan(a, planId, capabilitiesOf(p.permissions));
  }
}
