import { InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { emergencyProceeding } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { addBusinessDays } from '../../../common/business-days.js';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  REMOVAL_LISTENER_BINDING,
  type RemovalFacts,
  type RemovalListenerBinding,
  SERVICE_CASES,
  type ServiceCases,
} from '../../casework/casework.api.js';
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
import { IcwaAccess } from './icwa-access.js';
import { audit, blank, childCase, courtSetting, notAfter, plusDays, saveRow } from './icwa-court-common.js';
import { fieldError, reasonToKnow } from './icwa.store.js';

type Row = typeof emergencyProceeding.$inferSelect;
const HEARING = 'icwa-emergency-hearing';
const ENDS = 'icwa-emergency-ends';

export interface EmergencyOpen {
  readonly caseId: string;
  readonly removedAt: string;
  readonly imminentHarm: string;
  readonly tribeContactEfforts?: string | undefined;
}
export interface EmergencyExtension {
  readonly findingsOn: string;
  readonly extendedTo: string;
  /** The three findings of Minn. Stat. 260.758 subd. 5(c), by clear and convincing evidence. */
  readonly stillNecessary: boolean;
  readonly transferNotPossible: boolean;
  readonly proceedingNotPossible: boolean;
  readonly note?: string | undefined;
}

/**
 * Emergency proceedings (increment 179; ICWA-19; M2 `mn-icwa-court` Emergency proceedings; 25 U.S.C.
 * 1922; 25 CFR 23.113; Minn. Stat. 260.758). An emergency removal of a child with reason to know
 * needs a hearing within 72 hours, excluding weekends and holidays, and ends as soon as it is no
 * longer necessary, and in any case after 30 days unless the court finds, by clear and convincing
 * evidence, that it is still necessary, the case cannot be transferred to the tribal court, and a
 * placement proceeding with every protection could not be started (subd. 5(c)). Approving an
 * involuntary removal opens the record when `icwa.court-timeframes` emergency-on-removal is yes.
 */
@Injectable()
export class IcwaEmergency implements OnModuleInit {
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
    this.removals.addRemovalListener({ removalApproved: (tx, facts) => this.fromRemoval(tx, facts) });
  }

  list(tx: Tx, childId: string) {
    return tx.db
      .select()
      .from(emergencyProceeding)
      .where(eq(emergencyProceeding.childPersonId, childId))
      .orderBy(desc(emergencyProceeding.removedAt));
  }

  open(actor: ActorContext, childId: string, input: EmergencyOpen) {
    return this.uow.run(actor, async (tx) => {
      const removedAt = new Date(input.removedAt);
      if (Number.isNaN(removedAt.getTime()) || removedAt > tx.now)
        throw fieldError('removedAt', 'INVALID', 'The removal time cannot be in the future.');
      return this.create(
        tx,
        childId,
        input.caseId,
        removedAt,
        null,
        input.imminentHarm,
        input.tribeContactEfforts,
      );
    });
  }

  hearing(
    actor: ActorContext,
    id: string,
    input: { heldOn: string; hearingId?: string | undefined },
    expected?: number,
  ) {
    return this.work(actor, id, expected, async (tx, row) => {
      notAfter('heldOn', input.heldOn, await this.calendar.today(tx), 'hearing date');
      if (input.heldOn < this.dateOf(row.removedAt, await this.calendar.timeZone(tx)))
        throw fieldError('heldOn', 'BEFORE_REMOVAL', 'The hearing cannot be before the removal.');
      const saved = await saveRow(
        tx,
        emergencyProceeding,
        row,
        { hearingHeldOn: input.heldOn, hearingId: input.hearingId ?? null },
        'emergency proceeding',
      );
      await this.timers.satisfy(tx, id, HEARING);
      await audit(tx, row.childPersonId, 'icwa.emergency-hearing', { emergencyId: id, ...input });
      return saved;
    });
  }

  extend(actor: ActorContext, id: string, input: EmergencyExtension, expected?: number) {
    return this.work(actor, id, expected, async (tx, row) => {
      if (!input.stillNecessary || !input.transferNotPossible || !input.proceedingNotPossible)
        throw fieldError(
          'findings',
          'REQUIRED',
          'Past 30 days the court must make all three findings of Minn. Stat. 260.758 subd. 5(c).',
        );
      notAfter('findingsOn', input.findingsOn, await this.calendar.today(tx), 'findings date');
      if (input.extendedTo <= row.endsBy)
        throw fieldError('extendedTo', 'NOT_LATER', 'The new end date is after the current one.');
      const saved = await saveRow(
        tx,
        emergencyProceeding,
        row,
        { endsBy: input.extendedTo, extendedOn: input.findingsOn, extensionNote: blank(input.note) },
        'emergency proceeding',
      );
      await this.timers.satisfy(tx, id, ENDS);
      await this.startTimer(
        tx,
        saved,
        ENDS,
        new Date(`${input.extendedTo}T12:00:00Z`),
        'Emergency removal ends',
      );
      await audit(tx, row.childPersonId, 'icwa.emergency-extended', {
        emergencyId: id,
        extendedTo: input.extendedTo,
      });
      return saved;
    });
  }

  end(actor: ActorContext, id: string, input: { endedOn: string; endReason: string }, expected?: number) {
    return this.work(actor, id, expected, async (tx, row) => {
      await assertCodes(tx, this.codes, [
        { field: 'endReason', table: 'emergency-end-reason', value: input.endReason },
      ]);
      notAfter('endedOn', input.endedOn, await this.calendar.today(tx), 'end date');
      const saved = await saveRow(
        tx,
        emergencyProceeding,
        row,
        { status: 'ended', ...input },
        'emergency proceeding',
      );
      await this.timers.satisfy(tx, id, HEARING);
      await this.timers.satisfy(tx, id, ENDS);
      await audit(tx, row.childPersonId, 'icwa.emergency-ended', { emergencyId: id, ...input });
      return saved;
    });
  }

  /** An approved involuntary removal of a child with reason to know (260.758 subd. 1). */
  private async fromRemoval(tx: Tx, facts: RemovalFacts): Promise<void> {
    if (facts.manner === 'voluntary') return;
    if ((await courtSetting(tx, this.defs, 'emergency-on-removal')) !== 'yes') return;
    if (!(await reasonToKnow(tx, facts.childPersonId))) return;
    const rows = await this.list(tx, facts.childPersonId);
    if (rows.some((r) => r.caseId === facts.caseId && r.status === 'active')) return;
    await this.create(tx, facts.childPersonId, facts.caseId, facts.removedAt, facts.removalId, null);
  }

  private async create(
    tx: Tx,
    childId: string,
    caseId: string,
    removedAt: Date,
    removalId: string | null,
    imminentHarm: string | null,
    tribeContactEfforts?: string,
  ): Promise<Row> {
    await childCase(tx, this.cases, childId, caseId);
    const open = (await this.list(tx, childId)).find((r) => r.caseId === caseId && r.status === 'active');
    if (open) throw new InvalidTransitionError('An emergency proceeding for this child is already open.');
    const zone = await this.calendar.timeZone(tx);
    const hearingDays = Number(await courtSetting(tx, this.defs, 'emergency-hearing-business-days')) || 3;
    const maxDays = Number(await courtSetting(tx, this.defs, 'emergency-max-days')) || 30;
    const hearingDueAt = addBusinessDays(removedAt, hearingDays, zone, await agencyHolidays(tx, this.codes));
    const endsBy = plusDays(this.dateOf(removedAt, zone), maxDays);
    const [row] = await tx.db
      .insert(emergencyProceeding)
      .values({
        agencyId: tx.actor.agencyId,
        childPersonId: childId,
        caseId,
        removalId,
        removedAt,
        imminentHarm: blank(imminentHarm),
        tribeContactEfforts: blank(tribeContactEfforts),
        hearingDueAt,
        endsBy,
        status: 'active',
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .returning();
    await this.startTimer(tx, row!, HEARING, hearingDueAt, 'ICWA emergency hearing due');
    await this.startTimer(tx, row!, ENDS, new Date(`${endsBy}T12:00:00Z`), 'Emergency removal ends');
    await audit(tx, childId, 'icwa.emergency-opened', {
      emergencyId: row!.id,
      caseId,
      removalId,
      hearingDueAt: hearingDueAt.toISOString(),
      endsBy,
    });
    return row!;
  }

  private async startTimer(tx: Tx, row: Row, key: string, dueAt: Date, label: string) {
    const ctx = await this.cases.context(tx, row.caseId);
    const owner = ctx.familyWorkerId ?? ctx.supervisorId;
    if (!owner) return;
    await this.timers.start(tx, {
      recordType: ICWA_RECORD,
      recordId: row.id,
      key,
      label: `${label} · ${ctx.caseNumber}`,
      dueAt,
      ownerUserId: owner,
      ruleRef: 'icwa.court-timeframes (Minn. Stat. 260.758)',
    });
  }

  private dateOf(at: Date, zone: string) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(at);
  }

  private work<T>(
    actor: ActorContext,
    id: string,
    expected: number | undefined,
    fn: (tx: Tx, row: Row) => Promise<T>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(emergencyProceeding).where(eq(emergencyProceeding.id, id));
      if (!row) throw new NotFoundError('Emergency proceeding not found');
      assertVersion(row.version, expected, 'emergency proceeding');
      if (row.status !== 'active') throw new InvalidTransitionError('This emergency proceeding has ended.');
      await this.access.assertWritable(tx, row.childPersonId, row.caseId);
      return fn(tx, row);
    });
  }
}
