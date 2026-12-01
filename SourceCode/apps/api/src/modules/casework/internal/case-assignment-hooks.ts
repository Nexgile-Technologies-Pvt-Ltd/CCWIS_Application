import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { ProgramAssignments } from '../../person/person.api.js';
import type { CaseAssignments } from '../../workflow/workflow.api.js';
import { ValidationError } from '@ccwis/contracts';
import { CASEWORK_EVENTS, SERVICE_CASE_RECORD } from '../casework.api.js';
import { saveCase, type ServiceCaseRow } from './casework.store.js';

/** Increment 120 (CJAMS ASSIGNMENTS): a dated assignment of a user to the service case. */
export function trackAssignment(
  assignments: CaseAssignments,
  tx: Tx,
  caseId: string,
  userId: string,
  responsibility: 'supervisor' | 'family',
): Promise<void> {
  return assignments.assign(tx, {
    recordType: SERVICE_CASE_RECORD,
    recordId: caseId,
    userId,
    responsibility,
  });
}

/** Increment 120 (CJAMS FD 03): closing or cancelling ends every worker and program assignment. */
export async function endCaseAssignments(
  assignments: CaseAssignments,
  programs: ProgramAssignments,
  tx: Tx,
  caseId: string,
  reason: 'case-closed' | 'case-cancelled',
): Promise<void> {
  await assignments.endAll(tx, caseId, reason);
  await programs.endAll(tx, {
    recordType: 'casework.service-case',
    recordId: caseId,
    endReason: 'case-closed',
  });
}

/**
 * Reopen on new information (FD 03): the case goes back to "to be assigned" with its supervisor,
 * and needs a family worker again.
 */
export async function reopenCase(
  tx: Tx,
  assignments: CaseAssignments,
  row: ServiceCaseRow,
  to: string,
  reason: string,
) {
  if (!reason.trim()) throw new ValidationError('Give the new information that reopens the case.');
  const updated = await saveCase(tx, row, {
    status: to,
    familyWorkerId: null,
    closedAt: null,
    closureResponseId: null,
    reopenCount: row.reopenCount + 1,
  });
  await trackAssignment(assignments, tx, row.id, row.supervisorId, 'supervisor');
  await tx.audit({
    action: 'casework.case-reopened',
    entityType: SERVICE_CASE_RECORD,
    entityId: row.id,
    before: { status: row.status },
    after: { status: to, reason },
  });
  await tx.publish({ name: CASEWORK_EVENTS.reopened, aggregateId: row.id, payload: {} });
  return updated;
}
