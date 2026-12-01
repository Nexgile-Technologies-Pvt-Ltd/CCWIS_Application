import { ConcurrencyConflictError, InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { courtOrder, hearing, legalAction } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { SERVICE_CASE_RECORD, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { ICWA_READER, type IcwaReader } from '../../icwa/icwa.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { COURT_EVENTS } from '../court.api.js';
import { assertCanRecord, fieldError } from './court.access.js';
import { lockedByTpr } from './court-tpr-lock.js';
import { continueHearing } from './court-continuance.js';
import { CourtTimers } from './court.timers.js';
import { CourtOrderListenerRegistry } from './court-order-listeners.js';
import { type PetitionDetails, petitionChildren, petitionDetails } from './court-petition.js';
import { assertHearingCourtCase } from './court-filing.service.js';
import { hearingUpdateDetails } from './court-hearing-update.js';
import {
  deriveOrder,
  type HearingDetails,
  type OrderDetails,
  validateHearingDetails,
} from './court-cjams.js';

export interface PetitionInput {
  readonly childPersonId: string;
  /** Increment 189 (ADP-9): CJAMS Petition for Child is a multi-select; one petition row per child. */
  readonly childPersonIds?: readonly string[] | undefined;
  /** Increment 189 (ADP-9): Other Client's named on Petition. */
  readonly otherClientPersonIds?: readonly string[] | undefined;
  readonly details?: PetitionDetails | undefined;
  readonly type: string;
  readonly filedOn: string;
  readonly court: string;
  readonly docketNumber?: string | undefined;
  readonly note?: string | undefined;
}
export interface HearingInput {
  readonly type: string;
  readonly scheduledAt: string;
  readonly judge?: string | undefined;
  /** Increment 177 (CJAMS hearing details). */
  readonly details?: HearingDetails | undefined;
  /** Increment 241 (OOH-12): the court case number the hearing is heard under. */
  readonly courtCaseId?: string | undefined;
}
export interface HearingOutcome {
  /** Increment 241 (Q-A9): Scheduled keeps the hearing scheduled and saves its details. */
  readonly status: 'scheduled' | 'held' | 'continued' | 'cancelled';
  /** Increment 241 (§B2): "Is there another court hearing Scheduled?" Yes needs the next hearing. */
  readonly anotherHearing?: 'yes' | 'no' | undefined;
  readonly heldAt?: string | undefined;
  readonly judge?: string | undefined;
  readonly continuanceReason?: string | undefined;
  /** The date the court continued the hearing to (increment 26, Q11-3). */
  readonly continuedTo?: string | undefined;
  readonly note?: string | undefined;
  /** Increment 177: the CJAMS hearing details and "Is there another court hearing scheduled?". */
  readonly details?: HearingDetails | undefined;
  readonly nextHearing?: { scheduledAt: string; type: string } | undefined;
}
export interface OrderInput {
  readonly orderedOn: string;
  /** The order type; from the hearing outcomes when not given (increment 177). */
  readonly type?: string | undefined;
  readonly outcomes?: readonly string[] | undefined;
  readonly removalId?: string | undefined;
  readonly details?: OrderDetails | undefined;
  readonly contraryToWelfare?: boolean | undefined;
  readonly reasonableEffortsPrevent?: boolean | undefined;
  readonly reasonableEffortsPermanency?: boolean | undefined;
  readonly bestInterest?: boolean | undefined;
  readonly permanencyGoal?: string | undefined;
  readonly qrtpDecision?: string | undefined;
  readonly noEffortsAcknowledged?: boolean | undefined;
  readonly note?: string | undefined;
}
/** Order type that terminates parental rights; hearings of that action are then locked (FD 07). */
const TPR_ORDER = 'tpr-granted';

/**
 * Court (model2.json flow `court`; data model §2.8; increment 11): petitions, hearings, one order
 * per held hearing with the IV-E findings, legal custody without overlaps, and parental rights.
 * The reference had no approvals here; the IV-E-relevant timers come from `court.timer-durations`.
 */
@Injectable()
export class CourtService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly timers: CourtTimers,
    private readonly orderListeners: CourtOrderListenerRegistry,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(ICWA_READER) private readonly icwa: IcwaReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  /**
   * Increment 189 (ADP-9): a petition for several children is one petition row per child (hearings,
   * orders and parental rights stay per child), grouped by `details.groupId`; the first row is
   * returned with the ids of all. A dependency petition satisfies the child's petition timer (OOH-55).
   */
  petition(actor: ActorContext, caseId: string, input: PetitionInput, caps: readonly string[]) {
    return this.recording(actor, caseId, caps, async (tx, ctx) => {
      const children = petitionChildren(ctx, input);
      await assertCodes(tx, this.codes, [{ field: 'type', table: 'petition-type', value: input.type }]);
      if (input.filedOn > (await this.calendar.today(tx)))
        throw fieldError('filedOn', 'IN_FUTURE', 'The filing date cannot be in the future.');
      const details = petitionDetails(input.details, children.length > 1);
      const rows = [];
      for (const childPersonId of children) {
        const [row] = await tx.db
          .insert(legalAction)
          .values({
            ...this.owned(actor, caseId),
            childPersonId,
            type: input.type,
            filedOn: input.filedOn,
            court: input.court.trim(),
            docketNumber: input.docketNumber?.trim() || null,
            status: 'open',
            note: input.note?.trim() || null,
            otherClientPersonIds: [...new Set(input.otherClientPersonIds ?? [])].filter(
              (o) => o !== childPersonId,
            ),
            details,
          })
          .returning();
        if (!row) throw new Error('Insert returned nothing');
        rows.push(row);
        await this.record(tx, caseId, 'court.petition-filed', { legalActionId: row.id, type: input.type });
        await tx.publish({
          name: COURT_EVENTS.petitionFiled,
          aggregateId: caseId,
          payload: { legalActionId: row.id },
        });
        await this.timers.petitionFiled(tx, ctx, childPersonId, input.type);
      }
      return { ...rows[0]!, ids: rows.map((r) => r.id) };
    });
  }

  scheduleHearing(actor: ActorContext, legalActionId: string, input: HearingInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const action = await this.action(tx, legalActionId);
      const ctx = await this.cases.context(tx, action.caseId);
      assertCanRecord(ctx, actor.userId, caps);
      if (action.status !== 'open') throw new InvalidTransitionError('This petition is no longer open.');
      await this.assertNotLocked(tx, legalActionId);
      await assertCodes(tx, this.codes, [{ field: 'type', table: 'hearing-type', value: input.type }]);
      await validateHearingDetails(tx, this.codes, input.details ?? {});
      if (input.courtCaseId) await assertHearingCourtCase(tx, input.courtCaseId, action);
      const [row] = await tx.db
        .insert(hearing)
        .values({
          ...this.owned(actor, action.caseId),
          legalActionId,
          type: input.type,
          scheduledAt: new Date(input.scheduledAt),
          status: 'scheduled',
          judge: input.judge?.trim() || null,
          details: input.details ?? {},
          courtCaseId: input.courtCaseId ?? null,
        })
        .returning();
      if (!row) throw new Error('Insert returned nothing');
      await this.record(tx, action.caseId, 'court.hearing-scheduled', {
        hearingId: row.id,
        type: input.type,
      });
      return row;
    });
  }

  /** Held, continued or cancelled; holding a hearing starts or satisfies the court timers. */
  recordOutcome(actor: ActorContext, hearingId: string, input: HearingOutcome, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.hearingRow(tx, hearingId);
      const action = await this.action(tx, row.legalActionId);
      const ctx = await this.cases.context(tx, row.caseId);
      assertCanRecord(ctx, actor.userId, caps);
      await this.assertNotLocked(tx, row.legalActionId, row.scheduledAt);
      if (row.status !== 'scheduled')
        throw new InvalidTransitionError('The outcome of this hearing is already recorded.');
      // Increment 241 (OOH-13, §B2): the Update Hearing checks, whatever the status.
      const checked = hearingUpdateDetails(input, action);
      await validateHearingDetails(tx, this.codes, checked);
      if (input.status === 'scheduled') {
        // Increment 241 (Q-A9): still Scheduled: the details are saved, nothing is concluded.
        if (input.nextHearing)
          throw fieldError(
            'nextHearing',
            'NOT_CONCLUDED',
            'Only a concluded hearing schedules the next one.',
          );
        const [kept] = await tx.db
          .update(hearing)
          .set({
            judge: input.judge?.trim() || row.judge,
            note: input.note?.trim() || row.note,
            details: { ...(row.details as HearingDetails), ...checked },
            version: row.version + 1,
            updatedBy: actor.userId,
            updatedAt: tx.now,
          })
          .where(and(eq(hearing.id, hearingId), eq(hearing.version, row.version)))
          .returning();
        if (!kept) throw new ConcurrencyConflictError('Someone else changed this hearing. Reload it.');
        await this.record(tx, row.caseId, 'court.hearing-updated', { hearingId, type: row.type });
        return kept;
      }
      // Increment 185 (ADP-10 follow-up): the date the hearing was held, not the day it was recorded;
      // without one, the scheduled time (or now, when that is still ahead).
      const heldAt =
        input.status === 'held'
          ? input.heldAt
            ? new Date(input.heldAt)
            : new Date(Math.min(row.scheduledAt.getTime(), tx.now.getTime()))
          : null;
      if (heldAt) {
        // ICWA notice gate (25 CFR 23.111; MN FR4.78): a gated hearing waits for timely notice.
        const on = new Intl.DateTimeFormat('en-CA', { timeZone: await this.calendar.timeZone(tx) }).format(
          row.scheduledAt,
        );
        const gate = await this.icwa.hearingGate(tx, action.childPersonId, {
          id: row.id,
          type: row.type,
          on,
        });
        if (!gate.allowed) throw fieldError('heldAt', 'ICWA_NOTICE', gate.reason);
      }
      if (heldAt && heldAt > tx.now)
        throw fieldError('heldAt', 'IN_FUTURE', 'A hearing cannot be held in the future.');
      if (input.status === 'continued' && !input.continuanceReason?.trim())
        throw fieldError('continuanceReason', 'REQUIRED', 'Give the reason the hearing was continued.');
      if (input.nextHearing) {
        if (input.status !== 'held')
          throw fieldError(
            'nextHearing',
            'NOT_CONCLUDED',
            'Only a concluded hearing schedules the next one.',
          );
        await assertCodes(tx, this.codes, [
          { field: 'nextHearing.type', table: 'hearing-type', value: input.nextHearing.type },
        ]);
        if (new Date(input.nextHearing.scheduledAt) <= (heldAt ?? tx.now))
          throw fieldError(
            'nextHearing.scheduledAt',
            'NOT_AFTER',
            'The next hearing must be after this one.',
          );
      }
      const [updated] = await tx.db
        .update(hearing)
        .set({
          status: input.status,
          heldAt,
          judge: input.judge?.trim() || row.judge,
          continuanceReason: input.continuanceReason?.trim() || null,
          note: input.note?.trim() || null,
          details: { ...(row.details as HearingDetails), ...checked },
          version: row.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(hearing.id, hearingId), eq(hearing.version, row.version)))
        .returning();
      if (!updated) throw new ConcurrencyConflictError('Someone else changed this hearing. Reload it.');
      if (heldAt) {
        await this.timers.hearingHeld(tx, ctx, action.childPersonId, row.type, heldAt);
        await tx.publish({ name: COURT_EVENTS.hearingHeld, aggregateId: row.caseId, payload: { hearingId } });
      }
      await this.record(tx, row.caseId, `court.hearing-${input.status}`, { hearingId, type: row.type });
      if (input.status === 'continued' && input.continuedTo)
        await continueHearing(tx, this.defs, row, input.continuedTo);
      // Increment 177 (MAP r667-670): the next hearing is scheduled on the same petition.
      if (input.nextHearing) {
        const [next] = await tx.db
          .insert(hearing)
          .values({
            ...this.owned(actor, row.caseId),
            legalActionId: row.legalActionId,
            type: input.nextHearing.type,
            scheduledAt: new Date(input.nextHearing.scheduledAt),
            status: 'scheduled',
            judge: updated.judge,
            // Increment 241: the next hearing stays under the same court case number.
            courtCaseId: row.courtCaseId,
          })
          .returning({ id: hearing.id });
        await this.record(tx, row.caseId, 'court.hearing-scheduled', {
          hearingId: next?.id,
          type: input.nextHearing.type,
        });
      }
      return updated;
    });
  }

  /** One order per held hearing. A finding of no reasonable efforts must be acknowledged (IV-E impact). */
  order(actor: ActorContext, hearingId: string, input: OrderInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.hearingRow(tx, hearingId);
      const action = await this.action(tx, row.legalActionId);
      const ctx = await this.cases.context(tx, row.caseId);
      assertCanRecord(ctx, actor.userId, caps);
      if (row.status !== 'held')
        throw new InvalidTransitionError('Record the hearing as held before its order.');
      const derived = await deriveOrder(tx, this.defs, this.codes, input.outcomes ?? [], input.details ?? {});
      const type = input.type || derived.type;
      if (!type) throw fieldError('outcomes', 'REQUIRED', 'Choose the hearing outcome.');
      if (input.removalId) {
        const removal = await this.cases.removalFacts(tx, input.removalId);
        if (removal.caseId !== row.caseId || removal.childPersonId !== action.childPersonId)
          throw fieldError('removalId', 'NOT_THIS_CHILD', 'Choose a removal episode of this child.');
      }
      const f = {
        contraryToWelfare: input.contraryToWelfare ?? derived.findings.contraryToWelfare,
        reasonableEffortsPrevent: input.reasonableEffortsPrevent ?? derived.findings.reasonableEffortsPrevent,
        reasonableEffortsPermanency:
          input.reasonableEffortsPermanency ?? derived.findings.reasonableEffortsPermanency,
        bestInterest: input.bestInterest ?? derived.findings.bestInterest,
      };
      await assertCodes(tx, this.codes, [
        { field: 'type', table: 'order-type', value: type },
        { field: 'permanencyGoal', table: 'permanency-goal', value: input.permanencyGoal ?? null },
        { field: 'qrtpDecision', table: 'qrtp-decision', value: input.qrtpDecision ?? null },
      ]);
      if (input.orderedOn > (await this.calendar.today(tx)))
        throw fieldError('orderedOn', 'IN_FUTURE', 'The order date cannot be in the future.');
      if (f.reasonableEffortsPrevent === false && !input.noEffortsAcknowledged)
        throw fieldError(
          'noEffortsAcknowledged',
          'ACKNOWLEDGE_NO_EFFORTS',
          'The court found no reasonable efforts to prevent removal. This affects Title IV-E eligibility; confirm to save.',
        );
      const [existing] = await tx.db
        .select({ id: courtOrder.id })
        .from(courtOrder)
        .where(eq(courtOrder.hearingId, hearingId));
      if (existing) throw new InvalidTransitionError('This hearing already has its order.');
      const [created] = await tx.db
        .insert(courtOrder)
        .values({
          ...this.owned(actor, row.caseId),
          hearingId,
          orderedOn: input.orderedOn,
          type,
          contraryToWelfare: f.contraryToWelfare ?? null,
          reasonableEffortsPrevent: f.reasonableEffortsPrevent ?? null,
          reasonableEffortsPermanency: f.reasonableEffortsPermanency ?? null,
          bestInterest: f.bestInterest ?? null,
          outcomes: [...new Set(input.outcomes ?? [])],
          removalId: input.removalId ?? null,
          details: input.details ?? {},
          permanencyGoal: input.permanencyGoal ?? null,
          qrtpDecision: input.qrtpDecision ?? null,
          noEffortsAcknowledged: input.noEffortsAcknowledged ?? false,
          note: input.note?.trim() || null,
        })
        .returning();
      if (!created) throw new Error('Insert returned nothing');
      await this.timers.orderRecorded(tx, ctx, action.childPersonId, created);
      // Increment 274 (D3): the guardianship agreement starts on the order of custody and guardianship.
      await this.orderListeners.orderRecorded(tx, {
        caseId: row.caseId,
        childPersonId: action.childPersonId,
        orderId: created.id,
        type,
        orderedOn: created.orderedOn,
      });
      await this.record(tx, row.caseId, 'court.order-recorded', {
        orderId: created.id,
        type,
        outcomes: created.outcomes,
        contraryToWelfare: created.contraryToWelfare,
        reasonableEffortsPrevent: created.reasonableEffortsPrevent,
        reasonableEffortsPermanency: created.reasonableEffortsPermanency,
      });
      await tx.publish({
        name: COURT_EVENTS.orderRecorded,
        aggregateId: row.caseId,
        payload: { orderId: created.id },
      });
      return created;
    });
  }

  private recording<T>(
    actor: ActorContext,
    caseId: string,
    caps: readonly string[],
    fn: (tx: Tx, ctx: Awaited<ReturnType<ServiceCases['context']>>) => Promise<T>,
  ): Promise<T> {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.cases.context(tx, caseId);
      assertCanRecord(ctx, actor.userId, caps);
      return fn(tx, ctx);
    });
  }

  /** Hearings of an action are locked once a TPR order exists on it (FD 07; court-tpr-lock.ts). */
  private async assertNotLocked(tx: Tx, legalActionId: string, hearingAt?: Date): Promise<void> {
    const tpr = await tx.db
      .select({ at: hearing.scheduledAt })
      .from(courtOrder)
      .innerJoin(hearing, eq(hearing.id, courtOrder.hearingId))
      .where(and(eq(hearing.legalActionId, legalActionId), eq(courtOrder.type, TPR_ORDER)));
    if (
      lockedByTpr(
        tpr.map((t) => t.at),
        hearingAt,
      )
    )
      throw new InvalidTransitionError(
        'Parental rights were terminated on this petition; its hearings are locked.',
      );
  }

  private async action(tx: Tx, id: string) {
    const [row] = await tx.db.select().from(legalAction).where(eq(legalAction.id, id));
    if (!row) throw new NotFoundError('Petition not found');
    return row;
  }

  private async hearingRow(tx: Tx, id: string) {
    const [row] = await tx.db.select().from(hearing).where(eq(hearing.id, id));
    if (!row) throw new NotFoundError('Hearing not found');
    return row;
  }

  private owned(actor: ActorContext, caseId: string) {
    return { agencyId: actor.agencyId, caseId, createdBy: actor.userId, updatedBy: actor.userId };
  }

  private record(tx: Tx, caseId: string, action: string, after: Record<string, unknown>) {
    return tx.audit({ action, entityType: SERVICE_CASE_RECORD, entityId: caseId, after });
  }
}
