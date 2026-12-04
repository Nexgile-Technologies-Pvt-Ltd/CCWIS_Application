import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { SERVICE_CASE_RECORD } from '../../casework/casework.api.js';
import type { CodeTableReader } from '../../config/config.api.js';
import { COURT_EVENTS } from '../court.api.js';

/**
 * A hearing's outcome or details, recorded on the case's trail as `court.hearing-<status>`.
 * C15 (CCWIS Field mobile app, MOB-NOTE-04): a scheduled hearing that changed (its details were
 * saved, or it was continued or cancelled) also publishes court.Hearing.Changed, and the product's
 * notify.subscriptions rule tells the case's family worker; a push to the phone waits for C10.
 */
export async function recordHearing(
  tx: Tx,
  codes: CodeTableReader,
  hearing: { readonly id: string; readonly caseId: string; readonly type: string },
  status: 'updated' | 'held' | 'continued' | 'cancelled',
): Promise<void> {
  const { id: hearingId, caseId, type } = hearing;
  await tx.audit({
    action: `court.hearing-${status}`,
    entityType: SERVICE_CASE_RECORD,
    entityId: caseId,
    after: { hearingId, type },
  });
  if (status === 'held') return;
  const title = (await codes.labelOf(tx, 'hearing-type', type)) ?? type;
  await tx.publish({
    name: COURT_EVENTS.hearingChanged,
    aggregateId: caseId,
    payload: { hearingId, title, status },
  });
}
