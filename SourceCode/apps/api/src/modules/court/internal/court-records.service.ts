import { ConcurrencyConflictError, InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { legalCustody, parentalRights } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { SERVICE_CASE_RECORD, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { COURT_EVENTS } from '../court.api.js';
import { assertCanRecord, assertMember, fieldError } from './court.access.js';
import { appealPending, type RightsDetails, validateRightsDetails } from './court-cjams.js';
import { assertCustodian } from './court-tpr-custody.js';

export interface CustodyInput {
  readonly childPersonId: string;
  readonly custodian: string;
  readonly custodianName?: string | undefined;
  readonly fromOn: string;
  readonly toOn?: string | undefined;
  /** Increment 177 (MAP r713-722). */
  readonly custodianPersonId?: string | undefined;
  readonly details?: Record<string, string | undefined> | undefined;
}
export interface RightsInput {
  readonly childPersonId: string;
  readonly parentPersonId: string;
  /** Required when granted; a denied TPR records the decision only (increment 177). */
  readonly status?: string | undefined;
  readonly effectiveOn: string;
  readonly appealed?: boolean | undefined;
  readonly decision?: 'granted' | 'denied' | undefined;
  readonly details?: RightsDetails | undefined;
}

/** Two custody periods share a day; an open end runs on (periods end on the next one's start). */
const overlaps = (
  a: { fromOn: string; toOn?: string | null | undefined },
  b: { fromOn: string; toOn?: string | null | undefined },
) => a.fromOn < (b.toOn ?? '9999-12-31') && b.fromOn < (a.toOn ?? '9999-12-31');

/** A denied TPR leaves the rights in place; readers of ended rights leave it out. */
export const TPR_DENIED = 'denied';

/**
 * Legal custody without overlaps and parental rights per parent (increment 11), with the CJAMS
 * custody and Termination of Parental Rights fields (increment 177). The TPR appeal is recorded
 * later by changing the record; while it is pending the termination counts as appealed.
 */
@Injectable()
export class CourtRecordsService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  /** A new period that starts after the open one ends it; any other overlap is refused (Q-254). */
  custody(actor: ActorContext, caseId: string, input: CustodyInput, caps: readonly string[]) {
    return this.recording(actor, caseId, caps, async (tx, ctx) => {
      await this.validateCustody(tx, ctx, input);
      const periods = await this.livePeriods(tx, caseId, input.childPersonId);
      for (const p of periods) {
        if (!p.toOn && input.fromOn > p.fromOn && !input.toOn) continue; // ended below
        if (overlaps(input, p))
          throw fieldError('fromOn', 'OVERLAP', 'This custody period overlaps another one for the child.');
      }
      await tx.db
        .update(legalCustody)
        .set({
          toOn: input.fromOn,
          version: sql`${legalCustody.version} + 1`,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(
          and(
            eq(legalCustody.childPersonId, input.childPersonId),
            eq(legalCustody.caseId, caseId),
            isNull(legalCustody.toOn),
            isNull(legalCustody.deletedAt),
          ),
        );
      const [row] = await tx.db
        .insert(legalCustody)
        .values({
          ...this.owned(actor, caseId),
          childPersonId: input.childPersonId,
          custodian: input.custodian,
          custodianName: input.custodianName?.trim() || null,
          custodianPersonId: input.custodianPersonId ?? null,
          details: input.details ?? {},
          fromOn: input.fromOn,
          toOn: input.toOn ?? null,
        })
        .returning();
      if (!row) throw new Error('Insert returned nothing');
      await this.record(tx, caseId, 'court.custody-recorded', {
        custodyId: row.id,
        custodian: input.custodian,
      });
      await tx.publish({
        name: COURT_EVENTS.custodyChanged,
        aggregateId: caseId,
        payload: { custodyId: row.id },
      });
      return row;
    });
  }

  /**
   * Increment 227 (OOH-D-12): corrects a custody record, the end date included. The changed period
   * may not overlap another live period of the child; unlike a new record, an edit ends nothing.
   */
  updateCustody(
    actor: ActorContext,
    caseId: string,
    id: string,
    input: CustodyInput,
    caps: readonly string[],
    expectedVersion?: number,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.liveCustody(tx, caseId, id);
      const ctx = await this.cases.context(tx, row.caseId);
      assertCanRecord(ctx, actor.userId, caps);
      assertVersion(row.version, expectedVersion, 'legal custody record');
      await this.validateCustody(tx, ctx, input);
      const others = (await this.livePeriods(tx, row.caseId, input.childPersonId)).filter((p) => p.id !== id);
      if (others.some((p) => overlaps(input, p)))
        throw fieldError('fromOn', 'OVERLAP', 'This custody period overlaps another one for the child.');
      const [updated] = await tx.db
        .update(legalCustody)
        .set({
          childPersonId: input.childPersonId,
          custodian: input.custodian,
          custodianName: input.custodianName?.trim() || null,
          custodianPersonId: input.custodianPersonId ?? null,
          details: input.details ?? {},
          fromOn: input.fromOn,
          toOn: input.toOn ?? null,
          version: row.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(legalCustody.id, id), eq(legalCustody.version, row.version)))
        .returning();
      if (!updated) throw new ConcurrencyConflictError('Someone else changed this record. Reload it.');
      await this.record(tx, row.caseId, 'court.custody-updated', {
        custodyId: id,
        custodian: updated.custodian,
        fromOn: updated.fromOn,
        toOn: updated.toOn,
      });
      await tx.publish({
        name: COURT_EVENTS.custodyChanged,
        aggregateId: row.caseId,
        payload: { custodyId: id },
      });
      return updated;
    });
  }

  /** Increment 227 (OOH-D-12): deletes a mistaken custody record (DM8 soft delete) with the reason. */
  deleteCustody(
    actor: ActorContext,
    caseId: string,
    id: string,
    reason: string,
    caps: readonly string[],
    expectedVersion?: number,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.liveCustody(tx, caseId, id);
      assertCanRecord(await this.cases.context(tx, row.caseId), actor.userId, caps);
      assertVersion(row.version, expectedVersion, 'legal custody record');
      const [deleted] = await tx.db
        .update(legalCustody)
        .set({
          deletedAt: tx.now,
          deletedReason: reason,
          version: row.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(legalCustody.id, id), eq(legalCustody.version, row.version)))
        .returning({ id: legalCustody.id, version: legalCustody.version });
      if (!deleted) throw new ConcurrencyConflictError('Someone else changed this record. Reload it.');
      await this.record(tx, row.caseId, 'court.custody-deleted', { custodyId: id, reason });
      await tx.publish({
        name: COURT_EVENTS.custodyChanged,
        aggregateId: row.caseId,
        payload: { custodyId: id, deleted: true },
      });
      return deleted;
    });
  }

  /** A custody record of the case in the path that is not deleted. */
  private async liveCustody(tx: Tx, caseId: string, id: string) {
    const [row] = await tx.db
      .select()
      .from(legalCustody)
      .where(and(eq(legalCustody.id, id), eq(legalCustody.caseId, caseId), isNull(legalCustody.deletedAt)));
    if (!row) throw new NotFoundError('Legal custody record not found');
    return row;
  }

  /** The child's custody periods on the case that are not deleted. */
  private livePeriods(tx: Tx, caseId: string, childPersonId: string) {
    return tx.db
      .select()
      .from(legalCustody)
      .where(
        and(
          eq(legalCustody.childPersonId, childPersonId),
          eq(legalCustody.caseId, caseId),
          isNull(legalCustody.deletedAt),
        ),
      );
  }

  private async validateCustody(
    tx: Tx,
    ctx: Awaited<ReturnType<ServiceCases['context']>>,
    input: CustodyInput,
  ): Promise<void> {
    assertMember(ctx, input.childPersonId, 'child', 'childPersonId');
    if (input.custodianPersonId && !ctx.members.some((m) => m.personId === input.custodianPersonId))
      throw fieldError('custodianPersonId', 'NOT_A_MEMBER', 'Choose a person on this case.');
    await assertCodes(tx, this.codes, [
      { field: 'custodian', table: 'custodian-type', value: input.custodian },
    ]);
    if (input.toOn && input.toOn < input.fromOn)
      throw fieldError('toOn', 'BEFORE_START', 'The end date cannot be before the start date.');
    // Increment 267 (D12): a custody a person holds names them; an agency custody names no person.
    await assertCustodian(tx, this.defs, input);
  }

  parentalRights(actor: ActorContext, caseId: string, input: RightsInput, caps: readonly string[]) {
    return this.recording(actor, caseId, caps, async (tx, ctx) => {
      assertMember(ctx, input.childPersonId, 'child', 'childPersonId');
      assertMember(ctx, input.parentPersonId, 'parent', 'parentPersonId');
      const denied = input.decision === 'denied';
      if (!denied && !input.status)
        throw fieldError('status', 'REQUIRED', 'Choose the status of the parental rights.');
      if (!denied)
        await assertCodes(tx, this.codes, [{ field: 'status', table: 'tpr-status', value: input.status! }]);
      const details = input.details ?? {};
      await validateRightsDetails(tx, this.codes, details);
      const [existing] = await tx.db
        .select({ id: parentalRights.id })
        .from(parentalRights)
        .where(
          and(
            eq(parentalRights.childPersonId, input.childPersonId),
            eq(parentalRights.parentPersonId, input.parentPersonId),
          ),
        );
      if (existing) throw new InvalidTransitionError('Parental rights for this parent are already recorded.');
      const [row] = await tx.db
        .insert(parentalRights)
        .values({
          ...this.owned(actor, caseId),
          childPersonId: input.childPersonId,
          parentPersonId: input.parentPersonId,
          status: denied ? TPR_DENIED : input.status!,
          effectiveOn: input.effectiveOn,
          appealed: (input.appealed ?? false) || (await appealPending(tx, this.defs, details)),
          decision: input.decision ?? 'granted',
          details,
        })
        .returning();
      if (!row) throw new Error('Insert returned nothing');
      await this.record(tx, caseId, 'court.parental-rights-recorded', {
        rightsId: row.id,
        status: row.status,
      });
      if (!denied)
        await tx.publish({
          name: COURT_EVENTS.parentalRightsEnded,
          aggregateId: caseId,
          payload: { rightsId: row.id },
        });
      return row;
    });
  }

  /** Increment 177: the TPR details and the appeal block, added after the decision. */
  updateRights(
    actor: ActorContext,
    id: string,
    input: { details: RightsDetails },
    caps: readonly string[],
    expectedVersion?: number,
  ) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(parentalRights).where(eq(parentalRights.id, id));
      if (!row) throw new NotFoundError('Parental rights record not found');
      assertCanRecord(await this.cases.context(tx, row.caseId), actor.userId, caps);
      assertVersion(row.version, expectedVersion, 'parental rights record');
      const details = { ...(row.details as RightsDetails), ...input.details };
      await validateRightsDetails(tx, this.codes, details);
      const [updated] = await tx.db
        .update(parentalRights)
        .set({
          details,
          appealed: await appealPending(tx, this.defs, details),
          version: row.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(parentalRights.id, id), eq(parentalRights.version, row.version)))
        .returning();
      if (!updated) throw new ConcurrencyConflictError('Someone else changed this record. Reload it.');
      await this.record(tx, row.caseId, 'court.parental-rights-updated', {
        rightsId: id,
        appealed: updated.appealed,
      });
      return updated;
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

  private owned(actor: ActorContext, caseId: string) {
    return { agencyId: actor.agencyId, caseId, createdBy: actor.userId, updatedBy: actor.userId };
  }

  private record(tx: Tx, caseId: string, action: string, after: Record<string, unknown>) {
    return tx.audit({ action, entityType: SERVICE_CASE_RECORD, entityId: caseId, after });
  }
}
