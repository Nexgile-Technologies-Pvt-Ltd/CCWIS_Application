import { ValidationError } from '@ccwis/contracts';
import { adoption, permanencyPlan } from '@ccwis/db';
import { planTransition } from '@ccwis/engine-workflow';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader, Timers } from '../../workflow/workflow.api.js';
import { PERMANENCY_WORKFLOW, SERVICE_CASE_RECORD } from '../casework.api.js';
import { reviewKey } from './permanency-review-due.js';

/** ADP4-32 (generic wording of the video's STOP message). */
export const ADOPTED_BIRTH_RECORD =
  'A permanency plan cannot be added to the birth record of an adopted child.';

/**
 * Increment 283 (ADP4-32, decision Q3): once break the link is approved, the child's birth record
 * takes no new permanency plan (the adoption case's new identity is the child's record from now on).
 */
export async function assertNotAdoptedBirthRecord(tx: Tx, childPersonId: string): Promise<void> {
  const [broken] = await tx.db
    .select({ id: adoption.id })
    .from(adoption)
    .where(and(eq(adoption.childPersonId, childPersonId), eq(adoption.breakStatus, 'approved')))
    .limit(1);
  if (broken)
    throw new ValidationError(ADOPTED_BIRTH_RECORD, [
      { field: 'childPersonId', code: 'ADOPTED_BIRTH_RECORD', message: ADOPTED_BIRTH_RECORD },
    ]);
}

/**
 * Increment 283 (ADP4-28, decision Q3): approving break the link ends the child's approved permanency
 * plan as "Goal achieved" (end reason `achieved`), achieved on the finalisation date, ended today, and
 * satisfies the plan review timer. The end is the plan workflow's own `end` transition, taken for the
 * family worker on the supervisor's approval.
 */
export async function endPlansAtAdoption(
  tx: Tx,
  deps: { defs: DefinitionReader; timers: Timers },
  input: { caseId: string; childPersonId: string; today: string; achievedOn: string | null },
): Promise<string[]> {
  const plans = await tx.db
    .select()
    .from(permanencyPlan)
    .where(
      and(
        eq(permanencyPlan.caseId, input.caseId),
        eq(permanencyPlan.childPersonId, input.childPersonId),
        eq(permanencyPlan.status, 'approved'),
      ),
    );
  const ended: string[] = [];
  for (const plan of plans) {
    const definition = await deps.defs.workflowAt(tx, PERMANENCY_WORKFLOW, plan.workflowVersion);
    const next = planTransition(definition, plan.status, 'end', {
      userId: tx.actor.userId,
      roles: ['casework.case.use'],
    });
    const endedOn = input.today < plan.goalSetOn ? plan.goalSetOn : input.today;
    await tx.db
      .update(permanencyPlan)
      .set({
        status: next.to,
        endedOn,
        endReason: 'achieved',
        achievedOn: input.achievedOn ?? endedOn,
        version: plan.version + 1,
        updatedBy: tx.actor.userId,
        updatedAt: tx.now,
      })
      .where(and(eq(permanencyPlan.id, plan.id), eq(permanencyPlan.version, plan.version)));
    await tx.audit({
      action: 'casework.permanency-ended',
      entityType: SERVICE_CASE_RECORD,
      entityId: input.caseId,
      after: { planId: plan.id, endReason: 'achieved', by: 'break-the-link' },
    });
    ended.push(plan.id);
  }
  if (ended.length) await deps.timers.satisfy(tx, input.caseId, reviewKey(input.childPersonId));
  return ended;
}
