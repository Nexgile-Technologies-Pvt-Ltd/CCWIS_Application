import { ConcurrencyConflictError, InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { icwaEarlyNotice, tribalAffiliation } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  assertNotSealedCase,
  REMOVAL_LISTENER_BINDING,
  type RemovalFacts,
  type RemovalListenerBinding,
  SERVICE_CASES,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { IcwaAccess } from './icwa-access.js';
import {
  agencyHolidays,
  assertCodes,
  CODE_TABLE_READER,
  type CodeTableReader,
} from '../../config/config.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { ICWA_RECORD } from '../icwa.api.js';
import { addBusinessDays } from '../../../common/business-days.js';
import { fieldError, reasonToKnow } from './icwa.store.js';

const TABLE = 'icwa.notice-timeframes';
const TIMER = 'icwa-early-notice-due';
type Row = typeof icwaEarlyNotice.$inferSelect;

export interface EarlyNoticeOpen {
  readonly caseId: string;
  readonly event: string;
  /** ISO instant of the event (the report, the start of services, the placement, the missing report). */
  readonly eventAt: string;
  readonly note?: string | undefined;
}
export interface EarlyNoticeRecord {
  readonly phoneAt?: string | undefined;
  readonly phoneContact?: string | undefined;
  readonly writtenAt?: string | undefined;
  readonly writtenMethod?: string | undefined;
}

/**
 * MIFPA early notice to tribes (increment 80; Q22-3). For each event the agency's
 * `icwa.notice-timeframes` sets whether notice is required and when it is due (hours, or business
 * days for a voluntary placement); one notice per tribe the child is affiliated with, each with a
 * timer for the family worker. A notice is sent once both the telephone and the written (email or
 * fax) notice are recorded; a notice sent after its due time is marked late. A voluntary placement
 * of a child with reason to know opens its notices when the removal is approved.
 */
@Injectable()
export class IcwaEarlyNotices implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly access: IcwaAccess,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(REMOVAL_LISTENER_BINDING) private readonly removals: RemovalListenerBinding,
  ) {}

  onModuleInit(): void {
    this.removals.addRemovalListener({ removalApproved: (tx, facts) => this.voluntaryPlacement(tx, facts) });
  }

  list(tx: Tx, childId: string) {
    return tx.db
      .select()
      .from(icwaEarlyNotice)
      .where(eq(icwaEarlyNotice.childPersonId, childId))
      .orderBy(desc(icwaEarlyNotice.eventAt), desc(icwaEarlyNotice.createdAt));
  }

  open(actor: ActorContext, childId: string, input: EarlyNoticeOpen) {
    return this.uow.run(actor, async (tx) => {
      await assertCodes(tx, this.codes, [
        { field: 'event', table: 'early-notice-event', value: input.event },
      ]);
      const eventAt = new Date(input.eventAt);
      if (Number.isNaN(eventAt.getTime()) || eventAt > tx.now)
        throw fieldError('eventAt', 'INVALID', 'The event time cannot be in the future.');
      const rows = await this.create(tx, childId, input.caseId, input.event, eventAt, input.note);
      if (!rows) throw new InvalidTransitionError('The agency does not require MIFPA notice for this event.');
      if (!rows.length)
        throw fieldError('tribe', 'NO_TRIBE', 'Record the tribes the child may be affiliated with first.');
      return rows;
    });
  }

  /** The telephone and the written notice; when both are recorded the notice is sent. */
  record(actor: ActorContext, id: string, input: EarlyNoticeRecord, expected?: number) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(icwaEarlyNotice).where(eq(icwaEarlyNotice.id, id));
      if (!row) throw new NotFoundError('Notice not found');
      assertVersion(row.version, expected, 'notice'); // Increment 132 (F4 phase 1)
      if (row.status === 'sent') throw new InvalidTransitionError('This notice was already sent.');
      await this.access.assertWritable(tx, row.childPersonId, row.caseId);
      await assertCodes(tx, this.codes, [
        { field: 'writtenMethod', table: 'early-notice-written', value: input.writtenMethod ?? null },
      ]);
      const at = (field: string, value: string | undefined) => {
        if (!value) return null;
        const d = new Date(value);
        if (Number.isNaN(d.getTime()) || d > tx.now || d < row.eventAt)
          throw fieldError(field, 'INVALID', 'The time is between the event and now.');
        return d;
      };
      const phoneAt = at('phoneAt', input.phoneAt) ?? row.phoneAt;
      const writtenAt = at('writtenAt', input.writtenAt) ?? row.writtenAt;
      if (input.writtenAt && !input.writtenMethod)
        throw fieldError('writtenMethod', 'REQUIRED', 'Say whether the written notice went by email or fax.');
      const sent = Boolean(phoneAt && writtenAt);
      const last = sent ? Math.max(phoneAt!.getTime(), writtenAt!.getTime()) : 0;
      const [updated] = await tx.db
        .update(icwaEarlyNotice)
        .set({
          phoneAt,
          phoneContact: input.phoneContact?.trim() || row.phoneContact,
          writtenAt,
          writtenMethod: input.writtenMethod ?? row.writtenMethod,
          status: sent ? 'sent' : 'due',
          late: sent ? last > row.dueAt.getTime() : null,
          version: row.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(icwaEarlyNotice.id, id), eq(icwaEarlyNotice.version, row.version)))
        .returning();
      if (!updated) throw new ConcurrencyConflictError('Someone else changed this notice. Reload it.');
      if (sent) await this.timers.satisfy(tx, id, TIMER);
      await this.audit(tx, row, sent ? 'icwa.early-notice-sent' : 'icwa.early-notice-recorded', {
        phone: Boolean(phoneAt),
        written: Boolean(writtenAt),
        late: updated.late,
      });
      return updated;
    });
  }

  /** Q22-3: a voluntary placement of a child with reason to know opens its notices. */
  private async voluntaryPlacement(tx: Tx, facts: RemovalFacts): Promise<void> {
    if (facts.manner !== 'voluntary') return;
    if (!(await reasonToKnow(tx, facts.childPersonId))) return;
    await this.create(tx, facts.childPersonId, facts.caseId, 'voluntary-placement', facts.removedAt);
  }

  /** One notice per affiliated tribe; null when the agency does not require notice for the event. */
  private async create(
    tx: Tx,
    childId: string,
    caseId: string,
    event: string,
    eventAt: Date,
    note?: string,
  ): Promise<Row[] | null> {
    const rule = (await this.defs.decide(tx, TABLE, { event })).outputs[0] ?? {};
    if (rule['enabled'] !== 'yes') return null;
    const ctx = await this.cases.context(tx, caseId);
    assertNotSealedCase(ctx); // Increment 139
    if (!ctx.members.some((m) => m.personId === childId && m.roles.includes('child')))
      throw fieldError('caseId', 'NOT_A_CHILD', 'The child is not a child of this case.');
    const tribes = await tx.db
      .selectDistinct({ tribe: tribalAffiliation.tribe })
      .from(tribalAffiliation)
      .where(and(eq(tribalAffiliation.childPersonId, childId), isNull(tribalAffiliation.endedOn)));
    const businessDays = Number(rule['businessDays'] ?? 0);
    const dueAt = businessDays
      ? addBusinessDays(
          eventAt,
          businessDays,
          await this.calendar.timeZone(tx),
          await agencyHolidays(tx, this.codes),
        )
      : new Date(eventAt.getTime() + Number(rule['hours'] ?? 0) * 3_600_000);
    const out: Row[] = [];
    for (const { tribe } of tribes) {
      const [row] = await tx.db
        .insert(icwaEarlyNotice)
        .values({
          agencyId: tx.actor.agencyId,
          childPersonId: childId,
          caseId,
          tribe,
          event,
          eventAt,
          dueAt,
          status: 'due',
          note: note?.trim() || null,
          createdBy: tx.actor.userId,
          updatedBy: tx.actor.userId,
        })
        .returning();
      out.push(row!);
      if (ctx.familyWorkerId ?? ctx.supervisorId)
        await this.timers.start(tx, {
          recordType: ICWA_RECORD,
          recordId: row!.id,
          key: TIMER,
          label: `MIFPA notice to the tribe due · ${ctx.caseNumber}`,
          dueAt,
          ownerUserId: ctx.familyWorkerId ?? ctx.supervisorId,
          ruleRef: `${TABLE}#${event} (${String(rule['ruleRef'] ?? '')})`.slice(0, 120),
        });
      await this.audit(tx, row!, 'icwa.early-notice-opened', { event, tribe, dueAt: dueAt.toISOString() });
    }
    return out;
  }

  private audit(tx: Tx, row: Row, action: string, after: Record<string, unknown>) {
    return tx.audit({
      action,
      entityType: ICWA_RECORD,
      entityId: row.childPersonId,
      after: { noticeId: row.id, caseId: row.caseId, ...after },
    });
  }
}
