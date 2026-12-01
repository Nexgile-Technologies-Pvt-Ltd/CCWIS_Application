import { permanencyPlan, removalEpisode } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { CourtLink } from './court-link.js';
import type { RemovalRow } from './removal.store.js';

const ASFA_TABLE = 'casework.asfa-tpr';
const DAY = 86_400_000;
const MONTH_DAYS = 30.44;
const COUNTED = ['in-care', 'exit-requested', 'ended'] as const;

/**
 * What Court adds to a removal (increment 26): the shelter care findings from the court's order
 * (Q11-1), and the federal 15-of-22-months rule (42 U.S.C. 675(5)(E); Q11-2), whose months and
 * window are `casework.asfa-tpr`. Time in care is counted from each removal; the rule's alternative
 * start (60 days after removal or the adjudication, if earlier) is not modelled yet.
 */
@Injectable()
export class RemovalCourtFacts {
  constructor(
    private readonly court: CourtLink,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  async facts(tx: Tx, e: RemovalRow) {
    const orders = await this.court.ordersForChild(tx, e.caseId, e.childPersonId);
    const removedOn = e.removedAt.toISOString().slice(0, 10);
    const shelter = orders.find(
      (o) => (o.hearingType === 'shelter' || o.type === 'shelter-care') && o.orderedOn >= removedOn,
    );
    return {
      courtShelter: shelter
        ? {
            orderedOn: shelter.orderedOn,
            contraryToWelfare: shelter.contraryToWelfare,
            reasonableEfforts: shelter.reasonableEffortsPrevent,
          }
        : null,
      tprTimeline: ['in-care', 'exit-requested'].includes(e.status) ? await this.timeline(tx, e) : null,
    };
  }

  private async timeline(tx: Tx, e: RemovalRow) {
    const setting = async (key: string) =>
      Number((await this.defs.decide(tx, ASFA_TABLE, { setting: key })).outputs[0]?.['value'] ?? 0);
    const months = await setting('months-in-care');
    const window = await setting('window-months');
    if (months <= 0 || window <= 0) return null;
    const now = tx.now.getTime();
    const from = now - window * MONTH_DAYS * DAY;
    const episodes = await tx.db
      .select({
        removedAt: removalEpisode.removedAt,
        exitAt: removalEpisode.exitAt,
        status: removalEpisode.status,
      })
      .from(removalEpisode)
      .where(
        and(eq(removalEpisode.childPersonId, e.childPersonId), inArray(removalEpisode.status, [...COUNTED])),
      );
    let days = 0;
    for (const x of episodes) {
      const start = Math.max(x.removedAt.getTime(), from);
      const end = x.status === 'ended' && x.exitAt ? x.exitAt.getTime() : now;
      if (end > start) days += (end - start) / DAY;
    }
    const threshold = months * MONTH_DAYS;
    const reached = days >= threshold;
    const date = new Date(now + (threshold - days) * DAY).toISOString().slice(0, 10);
    const petitions = await this.court.petitionTypesForChild(tx, e.caseId, e.childPersonId);
    // Q26-2: the exception is recorded on the child's approved permanency plan.
    const [plan] = await tx.db
      .select({ exception: permanencyPlan.tprException, reason: permanencyPlan.tprExceptionReason })
      .from(permanencyPlan)
      .where(
        and(
          eq(permanencyPlan.caseId, e.caseId),
          eq(permanencyPlan.childPersonId, e.childPersonId),
          eq(permanencyPlan.status, 'approved'),
        ),
      )
      .orderBy(desc(permanencyPlan.versionNo))
      .limit(1);
    return {
      monthsInCare: Math.round((days / MONTH_DAYS) * 10) / 10,
      thresholdMonths: months,
      windowMonths: window,
      reached,
      /** The date the threshold was reached, or will be if the child stays in care. */
      date,
      petitionFiled: petitions.includes('tpr'),
      exception: plan?.exception ? { code: plan.exception, reason: plan.reason } : null,
    };
  }
}
