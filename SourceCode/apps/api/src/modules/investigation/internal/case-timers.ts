import { ValidationError } from '@ccwis/contracts';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { addHours, type DefinitionReader, type Timers } from '../../workflow/workflow.api.js';
import { CASE_WORKFLOW_TABLE, INVESTIGATION_RECORD } from '../investigation.api.js';
import type { InvestigationRow } from './investigation.store.js';

/** Hours for a case timer from the `cps-ir.timer-durations` decision table (PR5). */
export async function hoursFor(
  tx: Tx,
  defs: DefinitionReader,
  timerKey: string,
): Promise<{ hours: number; ref: string }> {
  const r = await defs.decide(tx, 'cps-ir.timer-durations', { timer: timerKey });
  return { hours: Number(r.outputs[0]?.['hours'] ?? 0), ref: `${r.tableKey}@v${r.tableVersion}` };
}

/** Increment 89: the closure time by pathway (case-closure-ir, case-closure-ar), else case-closure. */
export async function closureHours(tx: Tx, defs: DefinitionReader, pathway: string) {
  const own = await defs.decide(tx, 'cps-ir.timer-durations', { timer: `case-closure-${pathway}` });
  if (own.outputs[0])
    return { hours: Number(own.outputs[0]['hours'] ?? 0), ref: `${own.tableKey}@v${own.tableVersion}` };
  return hoursFor(tx, defs, 'case-closure');
}

export async function startCaseTimer(
  tx: Tx,
  timers: Timers,
  row: InvestigationRow,
  t: { key: string; label: string; dueAt: Date; owner: string; ruleRef: string },
): Promise<void> {
  await timers.start(tx, {
    recordType: INVESTIGATION_RECORD,
    recordId: row.id,
    key: t.key,
    label: `${t.label} · ${row.caseNumber}`,
    dueAt: t.dueAt,
    ownerUserId: t.owner,
    ruleRef: t.ruleRef,
  });
}

export { addHours };

/** What the `cps.case-workflow` decision table configures for a pathway (PR5). */
export interface CaseWorkflowConfig {
  readonly workflowKey: string;
  readonly caseLabel: string;
  /** Form that closes the case instead of findings (e.g. AR summary); empty when none. */
  readonly summaryForm: string;
  readonly summaryLabel: string;
  readonly faceToFace: boolean;
  readonly closureTimer: boolean;
}

export async function caseWorkflowFor(
  tx: Tx,
  defs: DefinitionReader,
  pathway: string,
): Promise<CaseWorkflowConfig> {
  const r = await defs.decide(tx, CASE_WORKFLOW_TABLE, { pathway });
  const out = r.outputs[0];
  if (!out) throw new ValidationError(`No case workflow is configured for the ${pathway} pathway.`);
  return {
    workflowKey: String(out['workflowKey']),
    caseLabel: String(out['caseLabel'] ?? ''),
    summaryForm: String(out['summaryForm'] ?? ''),
    summaryLabel: String(out['summaryLabel'] ?? ''),
    // Tables from before these outputs existed started both timers.
    faceToFace: out['faceToFace'] !== false,
    closureTimer: out['closureTimer'] !== false,
  };
}
