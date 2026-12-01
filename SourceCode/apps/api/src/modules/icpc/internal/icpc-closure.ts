import { ValidationError } from '@ccwis/contracts';
import type { icpcRequest } from '@ccwis/db';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, type CodeTableReader } from '../../config/config.api.js';
import type { TenantCalendar } from '../../platform/platform.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';

/** Increment 180: a setting of `icpc.priority-closure` (Regulation No. 7, Form 100B). */
export async function priorityClosure(defs: DefinitionReader, tx: Tx, setting: string) {
  return (await defs.decide(tx, 'icpc.priority-closure', { setting })).outputs[0]?.['value'] ?? null;
}

export interface ClosureInput {
  readonly closureReason?: string | undefined;
  readonly closureSentOn?: string | undefined;
}

/**
 * Increment 180 (Form 100B): closing a request in a status of `closure-reason-from` (a placement the
 * receiving state approved) records why interstate supervision ended, and when the 100B was sent.
 */
export async function assertClosure(
  deps: { defs: DefinitionReader; codes: CodeTableReader; calendar: TenantCalendar },
  tx: Tx,
  row: typeof icpcRequest.$inferSelect,
  closure: ClosureInput,
): Promise<void> {
  const from = String((await priorityClosure(deps.defs, tx, 'closure-reason-from')) ?? '').split(',');
  if (from.includes(row.status) && !closure.closureReason) {
    const message = 'Give the closure reason for the ICPC-100B.';
    throw new ValidationError(message, [{ field: 'closureReason', code: 'REQUIRED', message }]);
  }
  await assertCodes(tx, deps.codes, [
    { field: 'closureReason', table: 'icpc-closure-reason', value: closure.closureReason ?? null },
  ]);
  if (closure.closureSentOn && closure.closureSentOn > (await deps.calendar.today(tx))) {
    const message = 'The date cannot be in the future.';
    throw new ValidationError(message, [{ field: 'closureSentOn', code: 'IN_FUTURE', message }]);
  }
}
