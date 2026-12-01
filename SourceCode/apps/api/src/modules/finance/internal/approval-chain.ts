import { ForbiddenError, ValidationError } from '@ccwis/contracts';
import {
  type Actor,
  assertCanApprove,
  planTransition,
  type WorkflowDefinition,
} from '@ccwis/engine-workflow';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { ApprovalDecision, DefinitionReader } from '../../workflow/workflow.api.js';

/** One level's approval of a chained request. */
export interface LevelApproval {
  readonly level: string;
  readonly by: string;
  readonly at: string;
  readonly note: string | null;
}

/** The approval levels for an amount, in order, from a decision table (e.g. `supervisor,fiscal`). */
export async function chainLevels(
  defs: DefinitionReader,
  tx: Tx,
  table: string,
  amountCents: number,
): Promise<string[]> {
  const result = await defs.decide(tx, table, { amountCents });
  const levels = String(result.outputs[0]?.['levels'] ?? '')
    .split(',')
    .map((l) => l.trim())
    .filter(Boolean);
  if (levels.length === 0) {
    const message = 'No approval chain is set up for this amount.';
    throw new ValidationError(message, [{ field: 'amountCents', code: 'INVALID', message }]);
  }
  return levels;
}

export interface ChainState {
  readonly status: string;
  readonly levels: readonly string[];
  readonly approvedLevels: number;
  readonly approvals: unknown;
  readonly submittedBy: string | null;
}

export interface ChainStep {
  readonly level: string;
  /** True when this approval was the last level's. */
  readonly last: boolean;
  readonly status: string;
  readonly approvedLevels: number;
  readonly approvals: LevelApproval[];
}

/**
 * Decides the current level of a chained request (increments 45 and 47). The workflow names each
 * level's action `approve-<level>`, whose approver roles say who may decide it, also for a return;
 * the last level's approval takes the `issue` transition, and a return the `return` transition. The
 * requester never approves, and one person approves at most one level of the same request.
 */
export function decideLevel(
  definition: WorkflowDefinition,
  row: ChainState,
  decision: ApprovalDecision,
  note: string | undefined,
  actor: Actor,
  fallbackSubmitter: string,
  now: Date,
): ChainStep {
  const level = row.levels[row.approvedLevels];
  if (!level) throw new ValidationError('Every level has already approved this request.', []);
  assertCanApprove(definition, `approve-${level}`, row.submittedBy ?? fallbackSubmitter, actor);
  const done = (row.approvals as LevelApproval[] | null) ?? [];
  if (done.some((a) => a.by === actor.userId))
    throw new ForbiddenError('You already approved this request at an earlier level.');
  const last = row.approvedLevels + 1 === row.levels.length;
  if (decision !== 'approve') {
    const step = planTransition(definition, row.status, 'return', actor);
    return { level, last, status: step.to, approvedLevels: row.approvedLevels, approvals: done };
  }
  const step = planTransition(definition, row.status, last ? 'issue' : `approve-${level}`, actor);
  return {
    level,
    last,
    status: step.to,
    approvedLevels: row.approvedLevels + 1,
    approvals: [...done, { level, by: actor.userId, at: now.toISOString(), note: note ?? null }],
  };
}
