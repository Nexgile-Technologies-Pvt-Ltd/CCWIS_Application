import { transitionPlan } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  dayIn,
  OOH_FACT_SOURCES,
  type OohFact,
  type OohFactRegistry,
  type OohFactScope,
  type OohFactSource,
  providesAny,
} from './ooh-fact-port.js';

/**
 * Increment 240: tells the out-of-home checklists (233), the case plan's Youth Transition Plan
 * sub-tab (239) and the right rail's next steps (244) that the youth's transition plan is done.
 * `transition-plan.approved`, about the youth, on the day the supervisor approved the version (a
 * version later made Historic still counts for its time). It meets the ongoing "Youth transition
 * plan (14 and over)" item.
 */
@Injectable()
export class TransitionPlanFacts implements OohFactSource, OnModuleInit {
  readonly key = 'transition-plan';
  readonly provides = providesAny(['transition-plan.approved']);

  constructor(@Inject(OOH_FACT_SOURCES) private readonly registry: OohFactRegistry) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async collect(tx: Tx, scope: OohFactScope): Promise<OohFact[]> {
    if (!scope.childPersonIds.length) return [];
    const rows = await tx.db
      .select()
      .from(transitionPlan)
      .where(
        and(
          eq(transitionPlan.caseId, scope.caseId),
          inArray(transitionPlan.youthPersonId, [...scope.childPersonIds]),
          inArray(transitionPlan.status, ['approved', 'superseded']),
        ),
      );
    return rows
      .filter((r) => r.decidedAt)
      .map((r) => ({
        fact: 'transition-plan.approved',
        childPersonId: r.youthPersonId,
        on: dayIn(r.decidedAt!, scope.timeZone),
        label: `Youth transition plan version ${r.versionNo}`,
        recordId: r.id,
      }));
  }
}
