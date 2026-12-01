import { assertMayDecide } from './approval-rules.js';
import { approvalRequest, numberSequence, timer } from '@ccwis/db';
import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { ForbiddenError, InvalidTransitionError } from '@ccwis/contracts';
import type {
  ApprovalDecision,
  ApprovalHistoryRow,
  ApprovalQueue,
  ApprovalSubmission,
  Numbering,
  OpenTimer,
  TimerStart,
  Timers,
} from '../workflow.api.js';
import { WORKFLOW_EVENTS } from '../workflow.api.js';

/**
 * Increment 162: what approval events carry for notifications — the kind, the record, who sent it
 * and to whom, and its title (the record's number, never a person's name).
 */
export const approvalPayload = (a: {
  kind: string;
  recordType: string;
  recordId: string;
  submittedBy: string;
  assignedTo?: string | null;
  title: string;
}) => ({
  kind: a.kind,
  recordType: a.recordType,
  recordId: a.recordId,
  submittedBy: a.submittedBy,
  assignedTo: a.assignedTo ?? null,
  title: a.title,
});

/** Approval submissions; decisions go through ApprovalService so the owning handler runs. */
@Injectable()
export class DbApprovalQueue implements ApprovalQueue {
  async submit(tx: Tx, s: ApprovalSubmission): Promise<string> {
    const [row] = await tx.db
      .insert(approvalRequest)
      .values({
        ...s,
        agencyId: tx.actor.agencyId,
        submittedBy: tx.actor.userId,
        submittedAt: tx.now,
        dueAt: s.dueAt ?? null,
        details: { ...(s.details ?? {}) },
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .returning({ id: approvalRequest.id });
    if (!row) throw new Error('Insert returned nothing');
    // Increment 162: the approver is told (notification subscriptions on this event).
    await tx.publish({
      name: WORKFLOW_EVENTS.approvalSubmitted,
      aggregateId: row.id,
      payload: approvalPayload({ ...s, submittedBy: tx.actor.userId }),
    });
    return row.id;
  }

  async resolve(
    tx: Tx,
    subjectId: string,
    decision: ApprovalDecision,
    note?: string,
    capabilities: readonly string[] = [],
  ): Promise<void> {
    const [pending] = await tx.db
      .select()
      .from(approvalRequest)
      .where(and(eq(approvalRequest.subjectId, subjectId), eq(approvalRequest.status, 'pending')));
    if (!pending) throw new InvalidTransitionError('Nothing is waiting for a decision here');
    assertMayDecide(pending, decision, note, tx.actor.userId, capabilities);
    if (decision === 'approve' && pending.submittedBy === tx.actor.userId) {
      throw new ForbiddenError('You cannot approve something you submitted.');
    }
    await tx.db
      .update(approvalRequest)
      .set({
        status: decision === 'approve' ? 'approved' : 'returned',
        decision,
        note: note ?? null,
        decidedBy: tx.actor.userId,
        decidedAt: tx.now,
        version: pending.version + 1,
        updatedBy: tx.actor.userId,
        updatedAt: tx.now,
      })
      .where(eq(approvalRequest.id, pending.id));
    // Increment 162: a decision taken on the record page tells the submitter too.
    await tx.publish({
      name: WORKFLOW_EVENTS.approvalDecided,
      aggregateId: pending.id,
      payload: {
        ...approvalPayload(pending),
        status: decision === 'approve' ? 'approved' : 'returned',
      },
    });
  }

  async cancelFor(tx: Tx, subjectId: string): Promise<void> {
    await tx.db
      .update(approvalRequest)
      .set({ status: 'cancelled', updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(approvalRequest.subjectId, subjectId), eq(approvalRequest.status, 'pending')));
  }

  async pendingFor(tx: Tx, subjectId: string) {
    const [row] = await tx.db
      .select({
        id: approvalRequest.id,
        version: approvalRequest.version,
        submittedBy: approvalRequest.submittedBy,
        assignedTo: approvalRequest.assignedTo,
      })
      .from(approvalRequest)
      .where(and(eq(approvalRequest.subjectId, subjectId), eq(approvalRequest.status, 'pending')))
      .limit(1);
    return row ?? null;
  }

  async historyFor(tx: Tx, recordIds: readonly string[]): Promise<ApprovalHistoryRow[]> {
    const ids = recordIds.filter(Boolean);
    if (!ids.length) return [];
    const rows = await tx.db
      .select()
      .from(approvalRequest)
      .where(inArray(approvalRequest.recordId, [...ids]))
      .orderBy(desc(approvalRequest.submittedAt));
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      subjectId: r.subjectId,
      title: r.title,
      recordId: r.recordId,
      submittedBy: r.submittedBy,
      submittedAt: r.submittedAt.toISOString(),
      assignedTo: r.assignedTo,
      status: r.status,
      decidedBy: r.decidedBy,
      decidedAt: r.decidedAt?.toISOString() ?? null,
      note: r.note,
      details: r.details ?? {},
      version: r.version,
    }));
  }
}

@Injectable()
export class DbTimers implements Timers {
  async start(tx: Tx, t: TimerStart): Promise<void> {
    await tx.db.insert(timer).values({
      ...t,
      ownerUserId: t.ownerUserId ?? null,
      ruleRef: t.ruleRef ?? null,
      agencyId: tx.actor.agencyId,
      createdBy: tx.actor.userId,
      updatedBy: tx.actor.userId,
    });
  }

  async satisfy(tx: Tx, recordId: string, key: string): Promise<void> {
    await tx.db
      .update(timer)
      .set({ status: 'satisfied', satisfiedAt: tx.now, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(timer.recordId, recordId), eq(timer.key, key), eq(timer.status, 'open')));
  }

  async cancelAll(tx: Tx, recordId: string): Promise<void> {
    await tx.db
      .update(timer)
      .set({ status: 'cancelled', updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(timer.recordId, recordId), eq(timer.status, 'open')));
  }

  async reschedule(tx: Tx, recordId: string, key: string, dueAt: Date, ruleRef: string): Promise<void> {
    await tx.db
      .update(timer)
      .set({ dueAt, ruleRef, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(timer.recordId, recordId), eq(timer.key, key), eq(timer.status, 'open')));
  }

  async reassign(tx: Tx, recordId: string, ownerUserId: string): Promise<void> {
    await tx.db
      .update(timer)
      .set({ ownerUserId, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(timer.recordId, recordId), eq(timer.status, 'open')));
  }

  /** Increment 162: open timers due before `before`, earliest first (reminders and escalation). */
  async openDue(tx: Tx, before: Date, limit = 1000): Promise<OpenTimer[]> {
    const rows = await tx.db
      .select({
        id: timer.id,
        recordType: timer.recordType,
        recordId: timer.recordId,
        key: timer.key,
        label: timer.label,
        dueAt: timer.dueAt,
        ownerUserId: timer.ownerUserId,
      })
      .from(timer)
      .where(and(inArray(timer.status, ['open', 'overdue']), lt(timer.dueAt, before)))
      .orderBy(asc(timer.dueAt))
      .limit(limit);
    return rows;
  }

  open(tx: Tx, recordId: string) {
    return tx.db
      .select({ key: timer.key, label: timer.label, dueAt: timer.dueAt, status: timer.status })
      .from(timer)
      .where(and(eq(timer.recordId, recordId), eq(timer.status, 'open')))
      .orderBy(asc(timer.dueAt));
  }
}

const PREFIX = {
  report: 'IR',
  investigation: 'CPS',
  'service-case': 'SVC',
  person: 'P',
  'purchase-authorization': 'PA',
  receivable: 'AR',
  icpc: 'ICPC',
  contact: 'CN',
  payment: 'PMT',
  'payment-detail': 'PD',
} as const;

/** Business numbers from a per-agency counter row (locked by the UPDATE), e.g. `IR-26-00042`. */
@Injectable()
export class DbNumbering implements Numbering {
  async next(tx: Tx, sequence: keyof typeof PREFIX): Promise<string> {
    const [row] = await tx.db
      .insert(numberSequence)
      .values({ agencyId: tx.actor.agencyId, name: sequence, nextValue: 2 })
      .onConflictDoUpdate({
        target: [numberSequence.agencyId, numberSequence.name],
        set: { nextValue: sql`${numberSequence.nextValue} + 1` },
      })
      .returning({ value: numberSequence.nextValue });
    const value = (row?.value ?? 2) - 1;
    const year = String(tx.now.getUTCFullYear()).slice(-2);
    return `${PREFIX[sequence]}-${year}-${String(value).padStart(5, '0')}`;
  }
}
