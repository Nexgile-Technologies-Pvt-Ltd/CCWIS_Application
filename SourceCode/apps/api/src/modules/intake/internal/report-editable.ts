import { InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { UserDirectory } from '../../authz/authz.api.js';
import { assertCodes, type CodeTableReader } from '../../config/config.api.js';
import type { ApprovalQueue } from '../../workflow/workflow.api.js';

/**
 * Who may change a report (increment 125, CJAMS: the supervisor can edit the intake while reviewing
 * it). A draft or returned report is open to intake staff. A report waiting for approval can be
 * changed only by a supervisor who may decide it: not the worker who sent it, and, when it was sent
 * to a chosen supervisor, only that supervisor. Every change is audited by the service that makes it.
 */
export async function assertReportEditable(
  tx: Tx,
  row: { id: string; status: string },
  approvals: ApprovalQueue,
  users: UserDirectory,
): Promise<void> {
  if (row.status === 'draft' || row.status === 'returned') return;
  if (row.status === 'pending-approval') {
    const me = tx.actor.userId;
    const pending = await approvals.pendingFor(tx, row.id);
    const decides = (await users.withCapability(tx, 'intake.report.decide')).some((u) => u.id === me);
    if (
      pending &&
      decides &&
      pending.submittedBy !== me &&
      (!pending.assignedTo || pending.assignedTo === me)
    )
      return;
    throw new InvalidTransitionError(
      'This report is waiting for the supervisor; only the supervisor reviewing it can change it.',
    );
  }
  throw new InvalidTransitionError('This report has been decided and can no longer be changed.');
}

/**
 * What the worker chooses on submit: the supervisor (increment 84, CJAMS: a default or an
 * alternative who makes screening decisions, not the worker) and the recommendation where no
 * screening tool applies (increment 126, intake-worker-recommendation).
 */
export async function assertSubmitChoices(
  tx: Tx,
  codes: CodeTableReader,
  users: UserDirectory,
  actorId: string,
  supervisorId: string | undefined,
  recommendation: { code: string } | undefined,
): Promise<void> {
  if (recommendation)
    await assertCodes(tx, codes, [
      { field: 'workerRecommendation', table: 'intake-worker-recommendation', value: recommendation.code },
    ]);
  // Increment 145 (CJAMS Supervisor List, v1 f0055): a supervisor is always chosen; no "any".
  if (!supervisorId) {
    const message = 'Choose the supervisor who approves this intake.';
    throw new ValidationError(message, [{ field: 'supervisorId', code: 'REQUIRED', message }]);
  }
  const deciders = await users.withCapability(tx, 'intake.report.decide');
  if (supervisorId === actorId || !deciders.some((u) => u.id === supervisorId)) {
    const message = 'Choose a supervisor who makes screening decisions.';
    throw new ValidationError(message, [{ field: 'supervisorId', code: 'INVALID', message }]);
  }
}

/** The recommendation columns to save; none when the worker gave none (an earlier one is kept). */
export function recommendationFields(
  recommendation: { code: string; note?: string | undefined } | undefined,
) {
  return recommendation
    ? {
        workerRecommendation: recommendation.code,
        workerRecommendationNote: recommendation.note?.trim() || null,
      }
    : {};
}
