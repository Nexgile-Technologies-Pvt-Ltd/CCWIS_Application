import { ForbiddenError } from '@ccwis/contracts';
import { RESTRICTED_READ } from '../../../common/access-scope.js';
import type { ActorContext, Tx } from '../../../infrastructure/unit-of-work.js';
import type { IntakeReader } from '../../intake/intake.api.js';
import { assertCanRead, assertNotSealed, loadCase } from './casework.store.js';
import type { InvestigationLink } from './investigation-link.js';

/**
 * Who may open a service case (moved from the case view, increment 204, so the assessment context
 * applies the very same rule): the case's own read rule, the worker of a still-open investigation of
 * the same report (Q8-6), and a restricted report's case only for the people on it (F2-b).
 */
export async function readableCase(
  tx: Tx,
  deps: { investigations: InvestigationLink; intake: IntakeReader },
  actor: ActorContext,
  id: string,
  caps: readonly string[],
) {
  const row = await loadCase(tx, id);
  const investigators = row.reportId
    ? await deps.investigations.openInvestigationWorkers(tx, row.reportId)
    : [];
  assertNotSealed(row, caps);
  if (!investigators.includes(actor.userId)) await assertCanRead(tx, row, actor, caps);
  if (
    row.reportId &&
    (await deps.intake.restricted(tx, [row.reportId])).size &&
    ![row.familyWorkerId, row.supervisorId, ...investigators].includes(actor.userId) &&
    !caps.includes(RESTRICTED_READ)
  )
    throw new ForbiddenError('This case is restricted.');
  return row;
}
