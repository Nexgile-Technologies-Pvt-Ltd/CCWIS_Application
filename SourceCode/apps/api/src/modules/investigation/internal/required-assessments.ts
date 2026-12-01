import { assessment } from '@ccwis/db';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { CodeTableReader } from '../../config/config.api.js';
import type { OrgUnitReader } from '../../platform/platform.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import type { Prerequisite } from '../investigation.api.js';

/** The completion check key prefix of an assessment an office requires. */
export const REQUIRED_ASSESSMENT = 'required-assessment:';
const OFFICES = 'assessment.substance-screen-offices';

/** The case's unit and every unit above it (an office's row matches its teams' cases). */
function unitChain(units: readonly { id: string; parentId: string | null }[], unitId: string): string[] {
  const byId = new Map(units.map((u) => [u.id, u]));
  const out: string[] = [];
  for (let id: string | null = unitId; id && !out.includes(id); id = byId.get(id)?.parentId ?? null)
    out.push(id);
  return out;
}

/**
 * Increment 206 (owner decision Q2): the assessments the case's office requires before the CPS case
 * is completed — the Caregiver Substance Use Screening where the office is on the admin-managed list
 * `assessment.substance-screen-offices` (COLLECT: office → template; empty by default, so nothing is
 * required). A listed template must have an approved (or completed) instance; the check is shown on
 * the completion checklist and refuses the completion request while it is not met.
 */
export async function requiredAssessmentChecks(
  tx: Tx,
  deps: { defs: DefinitionReader; codes: CodeTableReader; orgUnits: OrgUnitReader },
  row: { id: string; orgUnitId: string | null },
): Promise<Prerequisite[]> {
  if (!row.orgUnitId) return [];
  const templates = new Set<string>();
  for (const office of unitChain(await deps.orgUnits.all(tx), row.orgUnitId)) {
    const hits = await deps.defs.decide(tx, OFFICES, { office }).catch(() => null);
    for (const o of hits?.outputs ?? []) if (typeof o['template'] === 'string') templates.add(o['template']);
  }
  const out: Prerequisite[] = [];
  for (const template of templates) {
    const [done] = await tx.db
      .select({ id: assessment.id })
      .from(assessment)
      .where(
        and(
          eq(assessment.investigationId, row.id),
          eq(assessment.type, template),
          inArray(assessment.status, ['approved', 'completed']),
          isNull(assessment.deletedAt),
        ),
      )
      .limit(1);
    out.push({
      key: `${REQUIRED_ASSESSMENT}${template}`,
      label: `Approved ${(await deps.codes.labelOf(tx, 'assessment-type', template)) ?? template}`,
      met: !!done,
      detail: done ? 'Approved' : 'Required by the office; none approved',
    });
  }
  return out;
}
