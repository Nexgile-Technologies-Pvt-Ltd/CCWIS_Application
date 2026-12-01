import { calendarDateIn } from '@ccwis/contracts';
import { approvalRequest, timer } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray } from 'drizzle-orm';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { recordLink } from '../workflow.api.js';

export type QueueGroup = 'overdue' | 'today' | 'new' | 'upcoming' | 'done';

export interface QueueItem {
  readonly id: string;
  readonly group: QueueGroup;
  readonly kind: 'timer' | 'approval';
  readonly title: string;
  readonly detail: string;
  readonly dueAt: string | null;
  readonly link: string;
  readonly recordType: string;
  readonly recordId: string;
}

export interface QueueView {
  readonly groups: Readonly<Record<QueueGroup, readonly QueueItem[]>>;
  readonly counts: {
    readonly overdue: number;
    readonly today: number;
    readonly awaitingApproval: number;
    readonly mySubmissionsPending: number;
  };
}

const DAY = 86_400_000;

/**
 * "Next up" for the signed-in user (prototype redesign workspace): their timers grouped Overdue,
 * Today, New and Done, plus approvals waiting for them when they can decide. Dates are compared in
 * the agency time zone (engineering-standard §6.11).
 */
@Injectable()
export class WorkQueueService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  forUser(actor: ActorContext, canDecide: boolean): Promise<QueueView> {
    return this.uow.run(actor, async (tx) => {
      const tz = await this.calendar.timeZone(tx);
      const today = calendarDateIn(tx.now, tz);
      const timers = await tx.db
        .select()
        .from(timer)
        .where(and(eq(timer.ownerUserId, actor.userId), inArray(timer.status, ['open', 'overdue'])))
        .orderBy(asc(timer.dueAt))
        .limit(200);
      const done = await tx.db
        .select()
        .from(timer)
        .where(
          and(
            eq(timer.ownerUserId, actor.userId),
            eq(timer.status, 'satisfied'),
            gte(timer.satisfiedAt, new Date(tx.now.getTime() - 7 * DAY)),
          ),
        )
        .orderBy(desc(timer.satisfiedAt))
        .limit(10);
      const approvals = await tx.db
        .select()
        .from(approvalRequest)
        .where(eq(approvalRequest.status, 'pending'))
        .orderBy(asc(approvalRequest.submittedAt));
      const groups: Record<QueueGroup, QueueItem[]> = {
        overdue: [],
        today: [],
        new: [],
        upcoming: [],
        done: [],
      };
      for (const t of timers) {
        const due = calendarDateIn(t.dueAt, tz);
        const group: QueueGroup =
          t.dueAt < tx.now
            ? 'overdue'
            : due === today
              ? 'today'
              : t.createdAt > new Date(tx.now.getTime() - DAY)
                ? 'new'
                : 'upcoming';
        groups[group].push({
          id: t.id,
          group,
          kind: 'timer',
          title: t.label,
          detail: '',
          dueAt: t.dueAt.toISOString(),
          link: recordLink(t.recordType, t.recordId),
          recordType: t.recordType,
          recordId: t.recordId,
        });
      }
      for (const t of done) {
        groups.done.push({
          id: t.id,
          group: 'done',
          kind: 'timer',
          title: t.label,
          detail: 'Done',
          dueAt: t.dueAt.toISOString(),
          link: recordLink(t.recordType, t.recordId),
          recordType: t.recordType,
          recordId: t.recordId,
        });
      }
      // Increment 84: an approval routed to one supervisor waits in that supervisor's queue.
      const forMe = canDecide
        ? approvals.filter(
            (a) => a.submittedBy !== actor.userId && (a.assignedTo === null || a.assignedTo === actor.userId),
          )
        : [];
      for (const a of forMe) {
        const group: QueueGroup = a.dueAt && a.dueAt < tx.now ? 'overdue' : 'new';
        groups[group].push({
          id: a.id,
          group,
          kind: 'approval',
          title: a.title,
          detail: a.summary,
          dueAt: a.dueAt?.toISOString() ?? null,
          link: '/app/work/approvals',
          recordType: a.recordType,
          recordId: a.recordId,
        });
      }
      return {
        groups,
        counts: {
          overdue: groups.overdue.length,
          today: groups.today.length,
          awaitingApproval: forMe.length,
          mySubmissionsPending: approvals.filter((a) => a.submittedBy === actor.userId).length,
        },
      };
    });
  }
}
