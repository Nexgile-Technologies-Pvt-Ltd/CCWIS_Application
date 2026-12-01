import { report, reportParticipant } from '@ccwis/db';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { ReportListFacts } from '../intake.api.js';

/**
 * Increment 157 (CJAMS dashboard grids "My IR Cases", "My AR Cases", "My Service Case"): what the
 * case lists show about each case's intake, in two queries for any number of reports.
 */
export async function reportListFacts(
  tx: Tx,
  reportIds: readonly string[],
): Promise<Map<string, ReportListFacts>> {
  const ids = [...new Set(reportIds.filter(Boolean))];
  const out = new Map<string, ReportListFacts>();
  if (!ids.length) return out;
  const rows = await tx.db
    .select({
      id: report.id,
      reportNumber: report.reportNumber,
      receivedAt: report.receivedAt,
      purpose: report.purpose,
      county: report.county,
    })
    .from(report)
    .where(inArray(report.id, ids));
  const heads = await tx.db
    .select({ reportId: reportParticipant.reportId, personId: reportParticipant.personId })
    .from(reportParticipant)
    .where(
      and(
        inArray(reportParticipant.reportId, ids),
        eq(reportParticipant.headOfHousehold, true),
        isNull(reportParticipant.deletedAt),
      ),
    );
  for (const r of rows)
    out.set(r.id, {
      reportNumber: r.reportNumber,
      receivedAt: r.receivedAt,
      purpose: r.purpose,
      county: r.county,
      headOfHouseholdPersonId: heads.find((h) => h.reportId === r.id)?.personId ?? null,
    });
  return out;
}
