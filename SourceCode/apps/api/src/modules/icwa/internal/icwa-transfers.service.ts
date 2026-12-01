import { ConcurrencyConflictError, InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { jurisdictionTransfer } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertNotSealedCase, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { IcwaAccess } from './icwa-access.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { ICWA_RECORD } from '../icwa.api.js';
import { IcwaDisclosures } from './icwa-disclosures.service.js';
import { IcwaTransferReviews } from './icwa-transfer-reviews.service.js';
import { fieldError } from './icwa.store.js';

type TransferRow = typeof jurisdictionTransfer.$inferSelect;
const OUTCOME_TABLE = 'icwa.transfer-outcome';

export interface TransferRequest {
  readonly caseId: string;
  readonly tribe: string;
  readonly requestedBy: string;
  readonly requestedOn: string;
  /** Increment 79 (Minn. Stat. 260.763 subd. 4): written-motion | oral-on-record. */
  readonly requestMethod?: string | undefined;
  readonly note?: string | undefined;
}
export interface TransferFindings {
  readonly findingsOn: string;
  readonly hearingId?: string | undefined;
  readonly goodCauseToDeny: boolean;
  /** Increment 79 (Minn. Stat. 260.763 subd. 5): the ground, code table transfer-good-cause. */
  readonly goodCauseReason?: string | undefined;
  readonly note?: string | undefined;
  readonly objectedBy?: string | undefined;
  readonly objection?: string | undefined;
}

/**
 * Transfer of jurisdiction to tribal court (25 CFR 23.115–23.119; MN RFP FR5.78–5.84; increment
 * 22): the request, objections and the court's findings, then the outcome. Which outcomes need the
 * findings, and which finding, is the `icwa.transfer-outcome` table.
 */
@Injectable()
export class IcwaTransfers {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly access: IcwaAccess,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    private readonly disclosures: IcwaDisclosures,
    private readonly reviews: IcwaTransferReviews,
  ) {}

  list(tx: Tx, childId: string) {
    return tx.db
      .select()
      .from(jurisdictionTransfer)
      .where(eq(jurisdictionTransfer.childPersonId, childId))
      .orderBy(desc(jurisdictionTransfer.requestedOn), desc(jurisdictionTransfer.createdAt));
  }

  request(actor: ActorContext, childId: string, input: TransferRequest) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.cases.context(tx, input.caseId);
      assertNotSealedCase(ctx); // Increment 139
      if (!ctx.members.some((m) => m.personId === childId && m.roles.includes('child')))
        throw fieldError('caseId', 'NOT_A_CHILD', 'The child is not a child of this case.');
      await assertCodes(tx, this.codes, [
        { field: 'tribe', table: 'tribe', value: input.tribe },
        { field: 'requestedBy', table: 'transfer-requester', value: input.requestedBy },
        { field: 'requestMethod', table: 'transfer-request-method', value: input.requestMethod ?? null },
      ]);
      await this.notFuture(tx, 'requestedOn', input.requestedOn);
      if ((await this.list(tx, childId)).some((t) => t.caseId === input.caseId && t.status !== 'decided'))
        throw new InvalidTransitionError('A transfer request for this case is already open.');
      const [row] = await tx.db
        .insert(jurisdictionTransfer)
        .values({
          agencyId: actor.agencyId,
          childPersonId: childId,
          caseId: input.caseId,
          tribe: input.tribe,
          requestedBy: input.requestedBy,
          requestedOn: input.requestedOn,
          requestMethod: input.requestMethod ?? null,
          status: 'requested',
          note: input.note?.trim() || null,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await this.audit(tx, childId, 'icwa.transfer-requested', { transferId: row?.id, tribe: input.tribe });
      return row;
    });
  }

  findings(actor: ActorContext, id: string, input: TransferFindings, expected?: number) {
    return this.work(actor, id, async (tx, row) => {
      assertVersion(row.version, expected, 'transfer request');
      // Increment 132 (F4 phase 1). Increment 179: an ordered (pending) transfer keeps its findings.
      if (row.status !== 'requested')
        throw new InvalidTransitionError('The court already ordered this transfer.');
      await this.notFuture(tx, 'findingsOn', input.findingsOn);
      if (input.findingsOn < row.requestedOn)
        throw fieldError('findingsOn', 'BEFORE_REQUEST', 'The findings cannot be before the request.');
      // Minnesota limits good cause to deny to two grounds (260.763 subd. 5); the code table holds them.
      if (input.goodCauseToDeny && !input.goodCauseReason)
        throw fieldError('goodCauseReason', 'REQUIRED', 'Record the ground of good cause the court found.');
      await assertCodes(tx, this.codes, [
        {
          field: 'goodCauseReason',
          table: 'transfer-good-cause',
          value: input.goodCauseToDeny ? (input.goodCauseReason ?? null) : null,
        },
      ]);
      const updated = await this.save(tx, row, {
        findingsOn: input.findingsOn,
        findingsHearingId: input.hearingId ?? null,
        goodCauseToDeny: input.goodCauseToDeny,
        goodCauseReason: input.goodCauseToDeny ? (input.goodCauseReason ?? null) : null,
        findingsNote: input.note?.trim() || null,
        objectedBy: input.objectedBy?.trim() || null,
        objection: input.objection?.trim() || null,
      });
      await this.audit(tx, row.childPersonId, 'icwa.transfer-findings', {
        transferId: id,
        goodCauseToDeny: input.goodCauseToDeny,
      });
      return updated;
    });
  }

  decide(
    actor: ActorContext,
    id: string,
    input: { outcome: string; outcomeOn: string; note?: string | undefined },
  ) {
    return this.work(actor, id, async (tx, row) => {
      await assertCodes(tx, this.codes, [
        { field: 'outcome', table: 'transfer-outcome', value: input.outcome },
      ]);
      await this.notFuture(tx, 'outcomeOn', input.outcomeOn);
      const rule = (await this.defs.decide(tx, OUTCOME_TABLE, { outcome: input.outcome })).outputs[0] ?? {};
      if (rule['requiresFindings'] === true) {
        if (!row.findingsOn)
          throw new InvalidTransitionError('Record the court’s findings on the request first.');
        if (row.goodCauseToDeny !== rule['goodCauseToDeny'])
          throw new InvalidTransitionError(
            row.goodCauseToDeny
              ? 'The court found good cause to deny the transfer; the outcome is denied.'
              : 'The court found no good cause to deny; the request cannot be recorded as denied.',
          );
      }
      const updated = await this.save(tx, row, {
        status: 'decided',
        outcome: input.outcome,
        outcomeOn: input.outcomeOn,
        note: [row.note, input.note?.trim()].filter(Boolean).join('\n') || null,
      });
      await this.audit(tx, row.childPersonId, 'icwa.transfer-decided', {
        transferId: id,
        outcome: input.outcome,
        caseId: row.caseId,
        rule: OUTCOME_TABLE,
      });
      // Increment 179: a pending transfer's open review is no longer needed.
      await this.reviews.close(tx, row.id);
      // Increment 79 (25 CFR 23.119): records follow the case to the tribe.
      if (
        input.outcome === 'transferred' &&
        (await this.disclosures.setting(tx, 'disclose-on-transfer')) === 'yes'
      )
        await this.disclosures.open(tx, row.childPersonId, {
          caseId: row.caseId,
          tribe: row.tribe,
          kind: 'transfer',
          contents: ['case-plan', 'assessments', 'court', 'placements', 'health-education', 'contacts'],
          requestedOn: input.outcomeOn,
          transferId: row.id,
          note: 'Opened when the transfer to tribal court was recorded.',
        });
      return updated;
    });
  }

  private work<T>(actor: ActorContext, id: string, fn: (tx: Tx, row: TransferRow) => Promise<T>) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(jurisdictionTransfer).where(eq(jurisdictionTransfer.id, id));
      if (!row) throw new NotFoundError('Transfer request not found');
      // Increment 179: a transfer the court ordered stays open (pending) until its outcome.
      if (row.status !== 'requested' && row.status !== 'pending')
        throw new InvalidTransitionError('This transfer request is already decided.');
      await this.access.assertWritable(tx, row.childPersonId, row.caseId);
      return fn(tx, row);
    });
  }

  private async save(tx: Tx, current: TransferRow, changes: Partial<TransferRow>) {
    const [row] = await tx.db
      .update(jurisdictionTransfer)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(jurisdictionTransfer.id, current.id), eq(jurisdictionTransfer.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this request. Reload it.');
    return row;
  }

  private async notFuture(tx: Tx, field: string, on: string) {
    if (on > (await this.calendar.today(tx)))
      throw fieldError(field, 'IN_FUTURE', 'The date cannot be in the future.');
  }

  private audit(tx: Tx, childId: string, action: string, after: Record<string, unknown>) {
    return tx.audit({ action, entityType: ICWA_RECORD, entityId: childId, after });
  }
}
