import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { ApprovalQueue, DefinitionReader } from '../../workflow/workflow.api.js';
import type { CaseworkCheck } from '../casework.api.js';
import { CLOSURE_NOT_REQUIRED, closureSettingOn } from './service-case-closure-checks.js';
import type { ServiceCaseRow } from './casework.store.js';

/** Increment 118: deciding an item sent to another supervisor (a manager covering). */
const REASSIGN = 'workflow.approval.reassign';

/**
 * Increment 156 (CJAMS DECISION tab, v3 45m00s–46m24s): what the closure part of the case view needs.
 * - `closureChecks`: the Case Closure Checklist while the case is open, without the checks the
 *   agency switched off (casework.closure-settings) or the case type does not use (the Plan of Safe
 *   Care outside the types that need one).
 * - `closureApproval`: the pending closure request the signed-in supervisor may decide on the tab
 *   ("Approval status ( ) Approve ( ) Denied" + SUBMIT), with the version sent back as If-Match to
 *   the approval queue's decide route; null when there is none or it is not theirs to decide (they
 *   sent it, it went to another supervisor, or they do not approve service cases).
 * - `closureRecordRequired`: whether the agency still asks for the closure record (reason and
 *   "what changed"; `closure-recorded`, off by default as in CJAMS).
 */
export async function closureViewOf(
  tx: Tx,
  deps: {
    approvals: ApprovalQueue;
    defs: DefinitionReader;
    cases: { closureChecks(tx: Tx, row: ServiceCaseRow): Promise<CaseworkCheck[]> };
  },
  row: ServiceCaseRow,
  who: { safeCarePlan: boolean; userId: string; caps: readonly string[] },
): Promise<{
  closureChecks: CaseworkCheck[];
  closureApproval: { id: string; version: number } | null;
  closureRecordRequired: boolean;
}> {
  const closureChecks =
    row.status === 'open'
      ? (await deps.cases.closureChecks(tx, row)).filter(
          (c) =>
            (c.key !== 'safe-care-plan-approved' || who.safeCarePlan) && c.detail !== CLOSURE_NOT_REQUIRED,
        )
      : [];
  const pending = row.status === 'closure-requested' ? await deps.approvals.pendingFor(tx, row.id) : null;
  const mayDecide =
    pending !== null &&
    who.caps.includes('casework.case.approve') &&
    pending.submittedBy !== who.userId &&
    (!pending.assignedTo || pending.assignedTo === who.userId || who.caps.includes(REASSIGN));
  return {
    closureChecks,
    closureApproval: mayDecide && pending ? { id: pending.id, version: pending.version } : null,
    closureRecordRequired: await closureSettingOn(tx, deps.defs, 'closure-recorded', row.caseType),
  };
}
