import type { Tx } from '../infrastructure/unit-of-work.js';
import type { UserDirectory } from '../modules/authz/authz.api.js';
import type { ApprovalQueue } from '../modules/workflow/workflow.api.js';

/**
 * Increment 125 (CJAMS Decision history): every approval request on the records (the case and the
 * intake it came from), newest first, with who sent it, who it went to, who decided and the note.
 * Shared by the intake, CPS case and service case views.
 */
export async function decisionHistory(
  tx: Tx,
  approvals: ApprovalQueue,
  users: UserDirectory,
  recordIds: readonly (string | null | undefined)[],
) {
  const rows = await approvals.historyFor(
    tx,
    recordIds.filter((id): id is string => Boolean(id)),
  );
  const names = await users.names(tx, [
    ...new Set(rows.flatMap((r) => [r.submittedBy, r.assignedTo ?? '', r.decidedBy ?? '']).filter(Boolean)),
  ]);
  const name = (id: string | null) => (id ? (names[id] ?? 'Unknown user') : null);
  // Increment 156 (CJAMS DECISION grid ROLE column): the sender's role names.
  const profiles = await users.profiles(tx, [...new Set(rows.map((r) => r.submittedBy))]);
  return rows.map((r) => ({
    ...r,
    submittedByRoles: profiles[r.submittedBy]?.roles ?? [],
    submittedByName: name(r.submittedBy),
    assignedToName: name(r.assignedTo),
    decidedByName: name(r.decidedBy),
  }));
}
