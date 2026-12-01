import { ForbiddenError } from '@ccwis/contracts';
import { report } from '@ccwis/db';
import { Body, Controller, Headers, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { RESTRICTED_READ } from '../../../common/access-scope.js';
import { assertVersion, parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor } from '../../platform/platform.api.js';
import { loadReport } from './report.store.js';

/** Supervisors decide reports, so they mark and lift the restriction (increment 134, F2-b). */
export const RESTRICT = 'intake.report.decide';

/** The ids, among `reportIds`, of restricted reports (cases opened from them inherit it). */
export async function restrictedReports(tx: Tx, reportIds: readonly string[]): Promise<Set<string>> {
  const ids = [...new Set(reportIds.filter(Boolean))];
  if (!ids.length) return new Set();
  const rows = await tx.db
    .select({ id: report.id })
    .from(report)
    .where(and(inArray(report.id, ids), eq(report.restricted, true)));
  return new Set(rows.map((r) => r.id));
}

/**
 * Increment 134 (F2-b): a restricted report (CJAMS Restricted, a staff member's family, a high-
 * profile case) is seen by the worker who took it, by supervisors who decide reports, and by holders
 * of `case.restricted.read`. Other intake staff do not see it at all.
 */
export function canSeeReport(
  row: { restricted: boolean; screenerId: string; decidedBy: string | null },
  actor: { userId: string },
  capabilities: readonly string[],
): boolean {
  return (
    !row.restricted ||
    row.screenerId === actor.userId ||
    row.decidedBy === actor.userId ||
    capabilities.includes(RESTRICT) ||
    capabilities.includes(RESTRICTED_READ)
  );
}

export function assertCanSeeReport(
  row: Parameters<typeof canSeeReport>[0],
  actor: { userId: string },
  capabilities: readonly string[],
): void {
  if (!canSeeReport(row, actor, capabilities)) throw new ForbiddenError('This report is restricted.');
}

const RestrictBody = z.object({
  restricted: z.boolean(),
  reason: z.string().trim().min(5).max(2000),
});

/** Increment 134: a supervisor marks or lifts the restriction at any stage, with a reason; audited. */
@Injectable()
export class ReportRestrictedService {
  constructor(private readonly uow: UnitOfWork) {}

  set(actor: ActorContext, id: string, body: unknown, expected?: number) {
    const input = parseBody(RestrictBody, body);
    return this.uow.run(actor, async (tx) => {
      const row = await loadReport(tx, id);
      assertVersion(row.version, expected, 'report');
      const [saved] = await tx.db
        .update(report)
        .set({
          restricted: input.restricted,
          version: row.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(report.id, id), eq(report.version, row.version)))
        .returning({ id: report.id, version: report.version });
      if (!saved) assertVersion(row.version + 1, row.version, 'report');
      await tx.audit({
        action: input.restricted ? 'intake.report-restricted' : 'intake.report-unrestricted',
        entityType: 'intake.report',
        entityId: id,
        before: { restricted: row.restricted },
        after: { restricted: input.restricted, reason: input.reason },
      });
      return saved;
    });
  }
}

@Controller('intake/reports')
export class ReportRestrictedController {
  constructor(private readonly restricted: ReportRestrictedService) {}

  @Post(':id/restricted')
  @RequirePermission(RESTRICT, 'use')
  set(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentActor() a: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.restricted.set(a, id, body, parseIfMatch(ifMatch));
  }
}
