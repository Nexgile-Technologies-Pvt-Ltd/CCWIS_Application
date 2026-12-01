import type { Tx } from '../infrastructure/unit-of-work.js';
import type { UserDirectory } from '../modules/authz/authz.api.js';
import type { CaseAssignments } from '../modules/workflow/workflow.api.js';

/**
 * Increment 120 (CJAMS ASSIGNMENTS tab): a case's dated assignments with each user's name, oldest
 * first. Shared by the CPS case and the service case views.
 *
 * Increment 152 (CJAMS ASSIGNMENTS grid, v1 f1756 @58m30s: Local Department, Unit, Assigned By,
 * Assigned To, Responsibility, Child, Start Date, End Date): who made each assignment, and the
 * assigned user's unit and its local department (the unit at the agency's area level). The unit is
 * the user's home unit today (the assignment row does not keep the unit it was made in).
 */
export async function assignmentHistory(
  tx: Tx,
  assignments: CaseAssignments,
  users: UserDirectory,
  recordId: string,
) {
  const rows = await assignments.list(tx, recordId);
  const profiles = await users.profiles(tx, [...new Set(rows.flatMap((r) => [r.userId, r.assignedBy]))]);
  return rows.map((r) => {
    const to = profiles[r.userId];
    return {
      ...r,
      userName: to?.name ?? 'Unknown user',
      assignedByName: profiles[r.assignedBy]?.name ?? 'System',
      unit: to?.unit ?? null,
      localDepartment: to?.county ?? null,
    };
  });
}
