import { ForbiddenError, ValidationError } from '@ccwis/contracts';

/** Increment 118: deciding items the submitter sent to another supervisor (a manager covering). */
export const APPROVAL_REASSIGN = 'workflow.approval.reassign';

/**
 * Increment 118 (CJAMS: the worker chooses which supervisor gets the item): an item sent to a named
 * supervisor is decided by that supervisor, or by someone allowed to decide for others. Returning
 * an item needs a note saying what to change (CJAMS: "rejects with specific feedback").
 */
export function assertMayDecide(
  item: { assignedTo: string | null },
  decision: 'approve' | 'return',
  note: string | undefined,
  userId: string,
  capabilities: readonly string[],
): void {
  if (item.assignedTo && item.assignedTo !== userId && !capabilities.includes(APPROVAL_REASSIGN))
    throw new ForbiddenError('This was sent to another supervisor. They, or a manager, decide it.');
  if (decision === 'return' && !note?.trim())
    throw new ValidationError('Say what needs to change before returning it.', [
      { field: 'note', code: 'REQUIRED', message: 'Say what needs to change before returning it.' },
    ]);
}
