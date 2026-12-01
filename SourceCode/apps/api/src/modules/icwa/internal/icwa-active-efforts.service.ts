import { randomUUID } from 'node:crypto';
import { InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { activeEffort, activeEffortPeriod } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { IcwaAccess } from './icwa-access.js';
import { audit, blank, childCase, notAfter, saveRow } from './icwa-court-common.js';
import { fieldError } from './icwa.store.js';

type PeriodRow = typeof activeEffortPeriod.$inferSelect;
type EffortRow = typeof activeEffort.$inferSelect;

export interface EffortInput {
  readonly caseId: string;
  readonly effortOn: string;
  readonly element: string;
  readonly description: string;
  readonly partners?: string | undefined;
  readonly familyResponse?: string | undefined;
  readonly outcome?: string | undefined;
  readonly contactId?: string | undefined;
  /** Other children of the case the same effort was made for ("Apply to siblings"). */
  readonly siblingIds?: readonly string[] | undefined;
}
export interface DeterminationInput {
  readonly adequacy: string;
  readonly determinedBy: string;
  readonly hearingId?: string | undefined;
  readonly determinedOn: string;
  readonly distinctFromReasonable: boolean;
  readonly note?: string | undefined;
}

/**
 * Active efforts log (increment 179; ICWA-16; M2 `mn-icwa-active-efforts`; 25 U.S.C. 1912(d); 25
 * CFR 23.2, 23.120; Minn. Stat. 260.762). Each effort is recorded under one of the ten elements the
 * court must make findings on (260.762 subd. 2a(b)), optionally for the child's siblings too and
 * linked to the contact note it came from. Reporting periods gather the efforts; the supervisor or
 * the court records whether active efforts, distinct from reasonable efforts, were made; a period
 * is completed once it has ended and holds at least one effort. The compliance summary lists the
 * elements a period has no effort for.
 */
@Injectable()
export class IcwaActiveEfforts {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly access: IcwaAccess,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  /** Periods newest first, each with its efforts and the elements it has no effort for. */
  async view(tx: Tx, childId: string) {
    const periods = await tx.db
      .select()
      .from(activeEffortPeriod)
      .where(eq(activeEffortPeriod.childPersonId, childId))
      .orderBy(desc(activeEffortPeriod.periodFrom));
    const efforts = await tx.db
      .select()
      .from(activeEffort)
      .where(eq(activeEffort.childPersonId, childId))
      .orderBy(desc(activeEffort.effortOn), desc(activeEffort.createdAt));
    const elements = await this.codes.keys(tx, 'active-effort-element');
    const inPeriod = (p: PeriodRow, e: EffortRow) =>
      e.caseId === p.caseId && e.effortOn >= p.periodFrom && e.effortOn <= p.periodTo;
    return {
      elements,
      periods: periods.map((p) => {
        const mine = efforts.filter((e) => inPeriod(p, e));
        return {
          ...p,
          efforts: mine.map((e) => e.id),
          missingElements: elements.filter((k) => !mine.some((e) => e.element === k)),
        };
      }),
      efforts,
    };
  }

  record(actor: ActorContext, childId: string, input: EffortInput) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await childCase(tx, this.cases, childId, input.caseId);
      const children = [childId, ...new Set((input.siblingIds ?? []).filter((id) => id !== childId))];
      for (const id of children)
        if (!ctx.members.some((m) => m.personId === id && m.roles.includes('child')))
          throw fieldError('siblingIds', 'NOT_A_CHILD', 'Choose siblings who are children of this case.');
      await assertCodes(tx, this.codes, [
        { field: 'element', table: 'active-effort-element', value: input.element },
      ]);
      notAfter('effortOn', input.effortOn, await this.calendar.today(tx), 'effort date');
      const group = children.length > 1 ? randomUUID() : null;
      const out: EffortRow[] = [];
      for (const id of children) {
        if (await this.completedPeriod(tx, id, input.caseId, input.effortOn))
          throw new InvalidTransitionError('The reporting period of that date is complete.');
        const [row] = await tx.db
          .insert(activeEffort)
          .values({
            agencyId: actor.agencyId,
            childPersonId: id,
            caseId: input.caseId,
            effortOn: input.effortOn,
            element: input.element,
            description: input.description.trim(),
            partners: blank(input.partners),
            familyResponse: blank(input.familyResponse),
            outcome: blank(input.outcome),
            contactId: input.contactId ?? null,
            siblingGroupId: group,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();
        out.push(row!);
        await audit(tx, id, 'icwa.active-effort-recorded', {
          effortId: row!.id,
          caseId: input.caseId,
          element: input.element,
          siblingGroupId: group,
        });
      }
      return out;
    });
  }

  openPeriod(
    actor: ActorContext,
    childId: string,
    input: { caseId: string; periodFrom: string; periodTo: string },
  ) {
    return this.uow.run(actor, async (tx) => {
      await childCase(tx, this.cases, childId, input.caseId);
      if (input.periodTo < input.periodFrom)
        throw fieldError('periodTo', 'BEFORE_START', 'The period cannot end before it starts.');
      const others = await tx.db
        .select()
        .from(activeEffortPeriod)
        .where(
          and(eq(activeEffortPeriod.childPersonId, childId), eq(activeEffortPeriod.caseId, input.caseId)),
        );
      if (others.some((p) => p.periodFrom <= input.periodTo && input.periodFrom <= p.periodTo))
        throw fieldError('periodFrom', 'OVERLAPS', 'The period overlaps another reporting period.');
      const [row] = await tx.db
        .insert(activeEffortPeriod)
        .values({
          agencyId: actor.agencyId,
          childPersonId: childId,
          caseId: input.caseId,
          periodFrom: input.periodFrom,
          periodTo: input.periodTo,
          status: 'open',
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await audit(tx, childId, 'icwa.active-effort-period-opened', { periodId: row!.id, ...input });
      return row;
    });
  }

  /** The adequacy determination by the supervisor or the court (25 CFR 23.120; 260.762 subd. 2a). */
  determine(actor: ActorContext, id: string, input: DeterminationInput, expected?: number) {
    return this.period(actor, id, async (tx, row) => {
      assertVersion(row.version, expected, 'reporting period');
      await assertCodes(tx, this.codes, [
        { field: 'adequacy', table: 'active-efforts-adequacy', value: input.adequacy },
        { field: 'determinedBy', table: 'active-efforts-determined-by', value: input.determinedBy },
      ]);
      notAfter('determinedOn', input.determinedOn, await this.calendar.today(tx), 'determination date');
      if (input.determinedOn < row.periodFrom)
        throw fieldError('determinedOn', 'BEFORE_PERIOD', 'The determination cannot be before the period.');
      if (!input.distinctFromReasonable)
        throw fieldError(
          'distinctFromReasonable',
          'REQUIRED',
          'The determination is about active efforts, which are more than reasonable efforts (25 CFR 23.2).',
        );
      const saved = await saveRow(
        tx,
        activeEffortPeriod,
        row,
        {
          adequacy: input.adequacy,
          determinedBy: input.determinedBy,
          hearingId: input.hearingId ?? null,
          determinedOn: input.determinedOn,
          distinctFromReasonable: true,
          determinationNote: blank(input.note),
        },
        'reporting period',
      );
      await audit(tx, row.childPersonId, 'icwa.active-efforts-determined', {
        periodId: id,
        adequacy: input.adequacy,
        determinedBy: input.determinedBy,
      });
      return saved;
    });
  }

  complete(actor: ActorContext, id: string) {
    return this.period(actor, id, async (tx, row) => {
      const today = await this.calendar.today(tx);
      if (row.periodTo > today) throw new InvalidTransitionError('The period has not ended yet.');
      const efforts =
        (await this.view(tx, row.childPersonId)).periods.find((p) => p.id === id)?.efforts ?? [];
      if (!efforts.length) throw new InvalidTransitionError('Record the active efforts of the period first.');
      // ICWA-16: a completed period is locked, so its adequacy determination (25 CFR 23.120;
      // 260.762 subd. 2a) must be recorded before it is completed, or it could never be recorded.
      if (!row.adequacy || !row.determinedOn)
        throw new InvalidTransitionError(
          'Record whether active efforts were made (the determination) before completing the period; a completed period cannot be changed.',
        );
      const saved = await saveRow(
        tx,
        activeEffortPeriod,
        row,
        { status: 'complete', completedOn: today },
        'reporting period',
      );
      await audit(tx, row.childPersonId, 'icwa.active-effort-period-completed', {
        periodId: id,
        efforts: efforts.length,
      });
      return saved;
    });
  }

  private period<T>(actor: ActorContext, id: string, fn: (tx: Tx, row: PeriodRow) => Promise<T>) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(activeEffortPeriod).where(eq(activeEffortPeriod.id, id));
      if (!row) throw new NotFoundError('Reporting period not found');
      if (row.status === 'complete') throw new InvalidTransitionError('This reporting period is complete.');
      await this.access.assertWritable(tx, row.childPersonId, row.caseId);
      return fn(tx, row);
    });
  }

  private async completedPeriod(tx: Tx, childId: string, caseId: string, on: string) {
    const rows = await tx.db
      .select()
      .from(activeEffortPeriod)
      .where(and(eq(activeEffortPeriod.childPersonId, childId), eq(activeEffortPeriod.caseId, caseId)));
    return rows.some((p) => p.status === 'complete' && p.periodFrom <= on && on <= p.periodTo);
  }
}
