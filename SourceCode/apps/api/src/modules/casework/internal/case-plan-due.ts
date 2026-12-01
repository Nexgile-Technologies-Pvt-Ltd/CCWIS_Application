import { casePlan, servicePlan } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, gte } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  addHours,
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { type RemovalFacts, SERVICE_CASE_RECORD } from '../casework.api.js';
import { caseworkHours, loadCase } from './casework.store.js';
import { RemovalListeners } from './removal-listeners.js';
import { activeRemovals } from './removal.store.js';

export const CASE_PLAN_TIMER = 'case-plan-due';

/**
 * The case plan within 60 days of a child's removal (45 CFR 1356.21(g)(2); model2.json
 * `rfs-foster-care-services` timer "Case plan"; increment 20). An approved removal starts the timer
 * on the case unless a service plan was approved since the removal; approving a service plan version
 * satisfies it, and so does the last child leaving care first. Increment 239: so does approving
 * the child's case plan (OOH-46). The duration is `casework.timer-durations` row `case-plan-due`.
 */
@Injectable()
export class CasePlanDue implements OnModuleInit {
  constructor(
    private readonly listeners: RemovalListeners,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TIMERS) private readonly timers: Timers,
  ) {}

  onModuleInit(): void {
    this.listeners.addRemovalListener({
      removalApproved: (tx, facts) => this.start(tx, facts),
      removalEnded: (tx, facts) => this.endedInCare(tx, facts),
    });
  }

  async start(tx: Tx, facts: RemovalFacts): Promise<void> {
    const approvedSince = await tx.db
      .select({ id: servicePlan.id })
      .from(servicePlan)
      .where(
        and(
          eq(servicePlan.caseId, facts.caseId),
          eq(servicePlan.status, 'approved'),
          gte(servicePlan.decidedAt, facts.removedAt),
        ),
      )
      .limit(1);
    if (approvedSince.length) return;
    // Increment 239: an approved case plan of the child since the removal meets it too.
    const planSince = await tx.db
      .select({ id: casePlan.id })
      .from(casePlan)
      .where(
        and(
          eq(casePlan.caseId, facts.caseId),
          eq(casePlan.childPersonId, facts.childPersonId),
          eq(casePlan.status, 'approved'),
          gte(casePlan.decidedAt, facts.removedAt),
        ),
      )
      .limit(1);
    if (planSince.length) return;
    if ((await this.timers.open(tx, facts.caseId)).some((t) => t.key === CASE_PLAN_TIMER)) return;
    const due = await caseworkHours(tx, this.defs, CASE_PLAN_TIMER);
    const worker = (await loadCase(tx, facts.caseId)).familyWorkerId;
    await this.timers.start(tx, {
      recordType: SERVICE_CASE_RECORD,
      recordId: facts.caseId,
      key: CASE_PLAN_TIMER,
      label: `Case plan due after removal · ${facts.caseNumber}`,
      dueAt: addHours(facts.removedAt, due.hours),
      ...(worker ? { ownerUserId: worker } : {}),
      ruleRef: due.ref,
    });
  }

  /** No child left in care before a plan was approved: the case plan is no longer due. */
  private async endedInCare(tx: Tx, facts: RemovalFacts): Promise<void> {
    if ((await activeRemovals(tx, facts.caseId)).length === 0) await this.satisfy(tx, facts.caseId);
  }

  satisfy(tx: Tx, caseId: string): Promise<void> {
    return this.timers.satisfy(tx, caseId, CASE_PLAN_TIMER);
  }
}
