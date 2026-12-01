import { programAssignment } from '@ccwis/db';
import { and, eq, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { type DefinitionReader, publishPersonFollowUp } from '../../workflow/workflow.api.js';

/** Increment 205 (A-19, C-2.5): which follow-up a health record type raises, by program area. */
export const HEALTH_FOLLOW_UP_RULE = 'assessment.health-follow-up';

/**
 * A health record saved on a person (added, or its type changed) raises, on each case where the
 * person has an open program assignment, the follow-up `assessment.health-follow-up` decides for
 * the record type and the program area: a behavioural health entry on a child in an out-of-home
 * program reminds the worker to complete the CANS out-of-home; in an in-home program, the CANS-F.
 * Raised through the workflow fact (`workflow.AssessmentFollowUp.Raised.v1`), which becomes the
 * due item on the case. Returns the follow-ups raised.
 */
export async function raiseHealthFollowUps(
  tx: Tx,
  defs: Pick<DefinitionReader, 'decide'>,
  record: { readonly id: string; readonly personId: string; readonly type?: unknown },
): Promise<string[]> {
  if (typeof record.type !== 'string' || !record.type) return [];
  const open = await tx.db
    .select({
      recordType: programAssignment.recordType,
      recordId: programAssignment.recordId,
      programArea: programAssignment.programArea,
    })
    .from(programAssignment)
    .where(
      and(
        eq(programAssignment.personId, record.personId),
        isNull(programAssignment.deletedAt),
        isNull(programAssignment.endOn),
      ),
    );
  const raised: string[] = [];
  for (const a of open) {
    const hit = await defs.decide(tx, HEALTH_FOLLOW_UP_RULE, {
      healthType: record.type,
      programArea: a.programArea,
    });
    const followUp = String(hit.outputs[0]?.['followUp'] ?? 'none');
    if (followUp === 'none') continue;
    await publishPersonFollowUp(tx, {
      followUp,
      recordType: a.recordType,
      recordId: a.recordId,
      personId: record.personId,
      source: `person.health:${record.id}`,
    });
    raised.push(followUp);
  }
  return raised;
}
