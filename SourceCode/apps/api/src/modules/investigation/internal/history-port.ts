import { allegationFinding, investigation } from '@ccwis/db';
import { inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { InvestigationOutcome } from '../../intake/intake.api.js';

/**
 * Increment 98 (CJAMS CPS history clearance): for intake's history clearance, each investigation's
 * case number, disposition and the finding on each intake allegation.
 */
export async function investigationHistory(
  tx: Tx,
  investigationIds: readonly string[],
): Promise<Map<string, InvestigationOutcome>> {
  const out = new Map<string, InvestigationOutcome>();
  if (!investigationIds.length) return out;
  const ids = [...investigationIds];
  const rows = await tx.db
    .select({
      id: investigation.id,
      caseNumber: investigation.caseNumber,
      disposition: investigation.disposition,
    })
    .from(investigation)
    .where(inArray(investigation.id, ids));
  const findings = await tx.db
    .select({
      investigationId: allegationFinding.investigationId,
      allegationId: allegationFinding.allegationId,
      finding: allegationFinding.finding,
    })
    .from(allegationFinding)
    .where(inArray(allegationFinding.investigationId, ids));
  for (const r of rows)
    out.set(r.id, {
      caseNumber: r.caseNumber,
      disposition: r.disposition,
      findings: new Map(
        findings.filter((f) => f.investigationId === r.id).map((f) => [f.allegationId, f.finding]),
      ),
    });
  return out;
}
