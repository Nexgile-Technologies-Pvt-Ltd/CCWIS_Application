import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { addHours, type Timers } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import type { CaseConfig } from './casework.store.js';

/**
 * Increment 174 (CJAMS regression suite "Risk of Harm" r32: "Response timer should be running" on
 * the new service case): where the case type runs one, the intake's response time (SEN 48 hours,
 * risk of harm 5 days) becomes a timer on the case, held by the supervisor until a worker is assigned.
 */
export async function startResponseTimer(
  timers: Timers,
  tx: Tx,
  row: { id: string; caseNumber: string; supervisorId: string },
  config: CaseConfig,
  responseHours: number | undefined,
): Promise<void> {
  if (!config.responseTimer || responseHours === undefined) return;
  await timers.start(tx, {
    recordType: SERVICE_CASE_RECORD,
    recordId: row.id,
    key: 'response',
    label: `Response due · ${row.caseNumber}`,
    dueAt: addHours(tx.now, responseHours),
    ownerUserId: row.supervisorId,
    ruleRef: 'intake.response-hours',
  });
}
