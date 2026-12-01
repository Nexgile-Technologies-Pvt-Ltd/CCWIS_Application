import { calendarDateIn } from '@ccwis/contracts';
import { caseAssignment, timer } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, like } from 'drizzle-orm';
import { type PublishedEvent, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader, RECORD_FACTS, type RecordFacts } from '../workflow.api.js';
import { ASSESSMENT_FOLLOW_UP_EVENT } from './assessment-follow-ups.js';
import { dayAfter, endOfDayIn, FOLLOW_UP_TIMER, followUpKey } from './follow-up-dates.js';
import { followUpTemplate } from './follow-up-items.js';

const OPEN = ['open', 'overdue'] as const;
const DUE_RULE = 'assessment.follow-up-due';
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * Increment 205 (A-19): consumes `workflow.AssessmentFollowUp.Raised.v1` in the publishing
 * transaction (as the notify module does): each follow-up becomes a workflow timer on the record —
 * the case's "What is due", the owner's work queue, and the timer reminders and escalation. The due
 * day is the fact's `dueOn`, else today plus `assessment.follow-up-due` days (agency time zone, end
 * of day); the owner is the first open case assignment of the responsibilities that table names.
 * One open item per follow-up kind on a record (per person for a person-raised one): a second fact
 * for the same kind adds nothing.
 */
@Injectable()
export class AssessmentFollowUpTasks implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(RECORD_FACTS) private readonly facts: RecordFacts,
  ) {}

  onModuleInit(): void {
    this.uow.subscribe((tx, event) =>
      event.name === ASSESSMENT_FOLLOW_UP_EVENT ? this.dueItem(tx, event) : Promise.resolve(),
    );
  }

  async dueItem(tx: Tx, event: PublishedEvent): Promise<void> {
    const p = event.payload;
    const followUp = text(p['followUp']);
    const recordType = text(p['recordType']);
    const recordId = text(p['recordId']) || event.aggregateId;
    if (!followUp || followUp === 'none' || !recordType) return;
    const personId = text(p['personId']);
    const key = followUpKey(followUp, personId || text(p['assessmentId']));
    if (await this.alreadyOpen(tx, recordId, followUp, personId ? key : null)) return;
    const rule = await followUpTemplate(tx, this.defs, followUp);
    const due = await this.defs.decide(tx, DUE_RULE, { followUp });
    const row = due.outputs[0] ?? {};
    const tz = await this.calendar.timeZone(tx);
    const days = Number(row['days'] ?? 0);
    const day = text(p['dueOn']) || dayAfter(calendarDateIn(tx.now, tz), Number.isFinite(days) ? days : 0);
    const owner = await this.owner(tx, recordId, text(row['owner']));
    const number = await this.facts.labelOf(tx, recordType, recordId);
    await tx.db.insert(timer).values({
      agencyId: tx.actor.agencyId,
      recordType,
      recordId,
      key,
      label: number ? `${rule.label} · ${number}` : rule.label,
      dueAt: endOfDayIn(day, tz),
      ownerUserId: owner,
      ruleRef: text(p['dueOn']) ? null : `${due.tableKey}@v${due.tableVersion}`,
      createdBy: tx.actor.userId,
      updatedBy: tx.actor.userId,
    });
    await tx.audit({
      action: 'workflow.assessment-follow-up-due',
      entityType: recordType,
      entityId: recordId,
      after: { followUp, key, dueOn: day, ownerUserId: owner, raisedBy: event.id },
    });
  }

  private async alreadyOpen(tx: Tx, recordId: string, followUp: string, exact: string | null) {
    const rows = await tx.db
      .select({ id: timer.id })
      .from(timer)
      .where(
        and(
          eq(timer.recordId, recordId),
          exact ? eq(timer.key, exact) : like(timer.key, `${FOLLOW_UP_TIMER}:${followUp}:%`),
          inArray(timer.status, [...OPEN]),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  /** The first open assignment, in the order of the responsibilities the rule names. */
  private async owner(tx: Tx, recordId: string, owners: string): Promise<string | null> {
    const order = owners.split('|').filter(Boolean);
    if (!order.length) return null;
    const open = await tx.db
      .select({ userId: caseAssignment.userId, responsibility: caseAssignment.responsibility })
      .from(caseAssignment)
      .where(
        and(
          eq(caseAssignment.recordId, recordId),
          isNull(caseAssignment.endedAt),
          inArray(caseAssignment.responsibility, order),
        ),
      )
      .orderBy(desc(caseAssignment.startedAt));
    for (const r of order) {
      const hit = open.find((a) => a.responsibility === r);
      if (hit) return hit.userId;
    }
    return null;
  }
}
