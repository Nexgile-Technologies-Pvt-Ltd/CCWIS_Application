import { casePlan } from '@ccwis/db';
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
 * Increment 239: tells 233's checklists the case plan is done. `case-plan.approved`, about the
 * child, on the day the supervisor approved the version (a version later replaced still counts
 * for its time). It meets the first-60-days "Case plan (0–60 days)" item and the ongoing 6-month
 * "Case plan review" item.
 */
@Injectable()
export class CasePlanFacts implements OohFactSource, OnModuleInit {
  readonly key = 'case-plan';
  readonly provides = providesAny(['case-plan.approved']);

  constructor(@Inject(OOH_FACT_SOURCES) private readonly registry: OohFactRegistry) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async collect(tx: Tx, scope: OohFactScope): Promise<OohFact[]> {
    if (!scope.childPersonIds.length) return [];
    const rows = await tx.db
      .select()
      .from(casePlan)
      .where(
        and(
          eq(casePlan.caseId, scope.caseId),
          inArray(casePlan.childPersonId, [...scope.childPersonIds]),
          inArray(casePlan.status, ['approved', 'superseded']),
        ),
      );
    return rows
      .filter((r) => r.decidedAt)
      .map((r) => ({
        fact: 'case-plan.approved',
        childPersonId: r.childPersonId,
        on: dayIn(r.decidedAt!, scope.timeZone),
        label: `Case plan version ${r.versionNo}`,
        recordId: r.id,
      }));
  }
}
