import { hearing } from '@ccwis/db';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { SERVICE_CASE_RECORD } from '../../casework/casework.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { fieldError } from './court.access.js';

const CONTINUANCE_TABLE = 'court.continuance';

/**
 * A continued hearing is scheduled again for the date the court set when `court.continuance` says
 * `create` (Q11-3, increment 26); with `prompt` the worker schedules it from the Court tab.
 */
export async function continueHearing(
  tx: Tx,
  defs: DefinitionReader,
  row: typeof hearing.$inferSelect,
  continuedTo: string,
): Promise<void> {
  const rule = (await defs.decide(tx, CONTINUANCE_TABLE, { hearingType: row.type })).outputs[0];
  if (rule?.['action'] !== 'create') return;
  const at = new Date(continuedTo);
  if (Number.isNaN(at.getTime()) || at <= row.scheduledAt)
    throw fieldError('continuedTo', 'BEFORE_HEARING', 'The new date must be after the continued hearing.');
  const [next] = await tx.db
    .insert(hearing)
    .values({
      agencyId: tx.actor.agencyId,
      caseId: row.caseId,
      legalActionId: row.legalActionId,
      type: row.type,
      scheduledAt: at,
      status: 'scheduled',
      judge: row.judge,
      createdBy: tx.actor.userId,
      updatedBy: tx.actor.userId,
    })
    .returning();
  await tx.audit({
    action: 'court.hearing-scheduled',
    entityType: SERVICE_CASE_RECORD,
    entityId: row.caseId,
    after: { hearingId: next?.id, type: row.type, continuedFrom: row.id },
  });
}
