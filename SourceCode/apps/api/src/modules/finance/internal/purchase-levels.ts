import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import type { LevelApproval } from './approval-chain.js';

import { FINANCE_CASE_READ } from './finance-case.js';

const SETTINGS = 'finance.purchase-authorization-settings';

/** Approvers who read a case's purchase authorizations, each within its data scope (increment 135). */
export const PA_OVERSIGHT = [
  'finance.pa.approve-manager',
  'finance.pa.approve-director',
  'finance.pa.approve-fiscal',
  FINANCE_CASE_READ,
];

interface LevelState {
  readonly status: string;
  readonly levels: readonly string[];
  readonly approvedLevels: number;
  readonly approvals: unknown;
  readonly submittedBy: string | null;
  readonly createdBy: string;
  readonly assignedTo: string | null;
}

/** Increment 238: a `finance.purchase-authorization-settings` value ('' when not set). */
export async function paSetting(defs: DefinitionReader, tx: Tx, setting: string): Promise<string> {
  const r = await defs.decide(tx, SETTINGS, { setting });
  return String(r.outputs[0]?.['value'] ?? '');
}

/**
 * Increment 238 (B13 Funding Approval Status, Payment Approval Status, read-only): where one level of
 * the chain stands — Not required (not in this request's chain), Not started, Pending, Approved, or
 * Denied (returned or denied at that level).
 */
export function levelStatus(row: LevelState, level: string): string {
  const index = row.levels.indexOf(level);
  if (index < 0) return 'Not required';
  if (index < row.approvedLevels) return 'Approved';
  const decided = ((row.approvals as (LevelApproval & { returned?: boolean })[] | null) ?? []).some(
    (a) => a.level === level && a.returned,
  );
  if (decided) return 'Denied';
  if (row.status === 'submitted' && index === row.approvedLevels) return 'Pending';
  return 'Not started';
}

/**
 * Increment 238: whether the user may decide the waiting level on the record page — they hold the
 * level's approver role, did not request it or approve an earlier level, it was sent to them or to
 * everyone, and the supervisor level is the case's own supervisor's (Q45-2). The server checks the
 * same when the decision is sent; this only drives the buttons.
 */
export function canDecideLevel(
  definition: WorkflowDefinition,
  row: LevelState,
  userId: string,
  caps: readonly string[],
  caseSupervisorId: string | null,
): boolean {
  if (row.status !== 'submitted') return false;
  const level = row.levels[row.approvedLevels];
  if (!level) return false;
  const roles =
    definition.transitions.find((t) => t.action === `approve-${level}`)?.approval?.approverRoles ?? [];
  if (!roles.some((r) => caps.includes(r))) return false;
  if ((row.submittedBy ?? row.createdBy) === userId) return false;
  if (((row.approvals as LevelApproval[] | null) ?? []).some((a) => a.by === userId)) return false;
  if (row.assignedTo && row.assignedTo !== userId) return false;
  return level !== 'supervisor' || caseSupervisorId === userId;
}
