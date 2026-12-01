import { allegation, report } from '@ccwis/db';
import { and, asc, inArray, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { SdmScreening } from '../intake.api.js';

/**
 * Increment 189 (CC-10; FD 16 ¶12): the SDM screening of reports, as a connected service case shows
 * it: the recommended and final decisions, the pathway and response time, and the SDM items (the
 * maltreatment type and its SDM sub-type of each allegation). No narrative, no answers.
 */
export async function sdmScreenings(tx: Tx, reportIds: readonly string[]): Promise<SdmScreening[]> {
  if (reportIds.length === 0) return [];
  const rows = await tx.db
    .select({
      reportId: report.id,
      reportNumber: report.reportNumber,
      recorded: report.sdmResponseId,
      recommendedDecision: report.recommendedDecision,
      decision: report.decision,
      pathway: report.pathway,
      responseHours: report.responseHours,
      decidedAt: report.decidedAt,
    })
    .from(report)
    .where(and(inArray(report.id, [...reportIds]), isNull(report.deletedAt)))
    .orderBy(asc(report.receivedAt));
  const items = await tx.db
    .select({ reportId: allegation.reportId, type: allegation.type, subtype: allegation.subtype })
    .from(allegation)
    .where(and(inArray(allegation.reportId, [...reportIds]), isNull(allegation.deletedAt)));
  return rows.map((r) => ({
    reportId: r.reportId,
    reportNumber: r.reportNumber,
    recorded: Boolean(r.recorded),
    recommendedDecision: r.recommendedDecision,
    decision: r.decision,
    pathway: r.pathway,
    responseHours: r.responseHours,
    decidedAt: r.decidedAt?.toISOString() ?? null,
    items: [
      ...new Map(
        items
          .filter((i) => i.reportId === r.reportId)
          .map((i) => [`${i.type}:${i.subtype ?? ''}`, { type: i.type, subtype: i.subtype }]),
      ).values(),
    ],
  }));
}
