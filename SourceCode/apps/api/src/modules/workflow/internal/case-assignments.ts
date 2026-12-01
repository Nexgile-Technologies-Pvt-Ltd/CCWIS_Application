import { caseAssignment } from '@ccwis/db';
import { Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { CaseAssignmentView, CaseAssignments } from '../workflow.api.js';

/**
 * Who is assigned to a case, dated (increment 120; CJAMS ASSIGNMENTS tab). Assigning a user with a
 * responsibility ends the open assignment with that responsibility ("reassigned"); closing a case
 * ends them all ("case closed").
 */
@Injectable()
export class DbCaseAssignments implements CaseAssignments {
  async assign(
    tx: Tx,
    input: {
      recordType: string;
      recordId: string;
      userId: string;
      responsibility: string;
      alongside?: boolean;
    },
  ): Promise<void> {
    const open = await this.openOn(tx, input.recordId, input.responsibility);
    if (open.some((a) => a.userId === input.userId)) return;
    if (!input.alongside) for (const a of open) await this.end(tx, a.id, 'reassigned');
    await tx.db.insert(caseAssignment).values({
      agencyId: tx.actor.agencyId,
      recordType: input.recordType,
      recordId: input.recordId,
      userId: input.userId,
      responsibility: input.responsibility,
      startedAt: tx.now,
      createdBy: tx.actor.userId,
      updatedBy: tx.actor.userId,
    });
  }

  async endFor(
    tx: Tx,
    input: { recordId: string; userId: string; responsibility: string; endReason: string },
  ): Promise<number> {
    const open = (await this.openOn(tx, input.recordId, input.responsibility)).filter(
      (a) => a.userId === input.userId,
    );
    for (const a of open) await this.end(tx, a.id, input.endReason);
    return open.length;
  }

  async loads(tx: Tx, userIds: readonly string[]): Promise<Map<string, { open: number; total: number }>> {
    const result = new Map<string, { open: number; total: number }>();
    if (!userIds.length) return result;
    const rows = await tx.db
      .select({
        userId: caseAssignment.userId,
        open: sql<number>`count(distinct ${caseAssignment.recordId}) filter (where ${caseAssignment.endedAt} is null)`,
        total: sql<number>`count(distinct ${caseAssignment.recordId})`,
      })
      .from(caseAssignment)
      .where(inArray(caseAssignment.userId, [...userIds]))
      .groupBy(caseAssignment.userId);
    for (const r of rows) result.set(r.userId, { open: Number(r.open), total: Number(r.total) });
    return result;
  }

  async endAll(tx: Tx, recordId: string, endReason: string): Promise<number> {
    const open = await this.openOn(tx, recordId);
    for (const a of open) await this.end(tx, a.id, endReason);
    return open.length;
  }

  openFor(tx: Tx, userId: string, recordType: string) {
    return tx.db
      .select({ recordId: caseAssignment.recordId, responsibility: caseAssignment.responsibility })
      .from(caseAssignment)
      .where(
        and(
          eq(caseAssignment.userId, userId),
          eq(caseAssignment.recordType, recordType),
          isNull(caseAssignment.endedAt),
        ),
      );
  }

  async list(tx: Tx, recordId: string): Promise<CaseAssignmentView[]> {
    const rows = await tx.db
      .select()
      .from(caseAssignment)
      .where(eq(caseAssignment.recordId, recordId))
      .orderBy(asc(caseAssignment.startedAt));
    return rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      responsibility: r.responsibility,
      startedAt: r.startedAt.toISOString(),
      endedAt: r.endedAt?.toISOString() ?? null,
      endReason: r.endReason,
      assignedBy: r.createdBy,
    }));
  }

  private openOn(tx: Tx, recordId: string, responsibility?: string) {
    return tx.db
      .select({ id: caseAssignment.id, userId: caseAssignment.userId })
      .from(caseAssignment)
      .where(
        and(
          eq(caseAssignment.recordId, recordId),
          isNull(caseAssignment.endedAt),
          ...(responsibility ? [eq(caseAssignment.responsibility, responsibility)] : []),
        ),
      );
  }

  private end(tx: Tx, id: string, endReason: string) {
    return tx.db
      .update(caseAssignment)
      .set({ endedAt: tx.now, endReason, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(eq(caseAssignment.id, id));
  }
}
