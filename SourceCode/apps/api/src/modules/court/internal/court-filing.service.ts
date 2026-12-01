import { ConcurrencyConflictError, InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { courtCase, legalAction } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { SERVICE_CASE_RECORD, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { assertCanRecord, fieldError } from './court.access.js';
import { PetitionDetailsBody } from './court-petition.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

/** Increment 241 (OOH-12; spec part B §B2 "Court case numbers"): Client, number, Start and End Date. */
export const CourtCaseBody = z.object({
  clientPersonId: z.string().uuid(),
  courtCaseNumber: z.string().trim().min(1).max(60),
  startOn: isoDate,
  endOn: isoDate.optional(),
});
export type CourtCaseInput = z.infer<typeof CourtCaseBody>;

/**
 * Increment 241 (OOH-11; §B2 Petition): the details of a recorded petition, changed later. The
 * Court Petition ID is "To be confirmed" until the court gives it; it is entered here.
 */
export const PetitionUpdateBody = z.object({
  docketNumber: z.string().trim().max(60).optional(),
  otherClientPersonIds: z.array(z.string().uuid()).max(40).optional(),
  details: PetitionDetailsBody.optional(),
});
export type PetitionUpdateInput = z.infer<typeof PetitionUpdateBody>;

type CourtCaseRow = typeof courtCase.$inferSelect;

/** The court case numbers of a service case, as the view and the hearing form show them. */
export const courtCaseView = (c: CourtCaseRow, name: (id: string) => string) => ({
  id: c.id,
  clientPersonId: c.clientPersonId,
  clientName: name(c.clientPersonId),
  courtCaseNumber: c.courtCaseNumber,
  startOn: c.startOn,
  endOn: c.endOn,
  version: c.version,
});

/** The court cases of a service case, oldest first. */
export function courtCasesOf(tx: Tx, caseId: string) {
  return tx.db
    .select()
    .from(courtCase)
    .where(eq(courtCase.caseId, caseId))
    .orderBy(asc(courtCase.startOn), asc(courtCase.createdAt));
}

/**
 * The court case a hearing is heard under: one of the case's court cases whose client is named on
 * the petition (its child or another client).
 */
export async function assertHearingCourtCase(
  tx: Tx,
  courtCaseId: string,
  petition: { caseId: string; childPersonId: string; otherClientPersonIds: readonly string[] },
): Promise<void> {
  const [row] = await tx.db
    .select({ caseId: courtCase.caseId, clientPersonId: courtCase.clientPersonId })
    .from(courtCase)
    .where(eq(courtCase.id, courtCaseId));
  const clients = [petition.childPersonId, ...petition.otherClientPersonIds];
  if (!row || row.caseId !== petition.caseId || !clients.includes(row.clientPersonId))
    throw fieldError(
      'courtCaseId',
      'NOT_THIS_PETITION',
      'Choose a court case number of a client named on this petition.',
    );
}

/**
 * Increment 241 (OOH-11, OOH-12): court case numbers, recorded once per client through their own
 * dialog, and the later details of a petition (Court Petition ID, attorneys, other clients).
 * Recording follows the court rule (`assertCanRecord`): the family worker or supervisor of an open,
 * unsealed case, from the session identity.
 */
@Injectable()
export class CourtFilingService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
  ) {}

  addCourtCase(actor: ActorContext, caseId: string, input: CourtCaseInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.cases.context(tx, caseId);
      assertCanRecord(ctx, actor.userId, caps);
      if (!ctx.members.some((m) => m.personId === input.clientPersonId))
        throw fieldError('clientPersonId', 'NOT_ON_CASE', 'Choose a client on this case.');
      if (input.endOn && input.endOn < input.startOn)
        throw fieldError('endOn', 'BEFORE_START', 'The end date cannot be before the start date.');
      const number = input.courtCaseNumber.trim();
      const [same] = await tx.db
        .select({ id: courtCase.id })
        .from(courtCase)
        .where(
          and(
            eq(courtCase.caseId, caseId),
            eq(courtCase.clientPersonId, input.clientPersonId),
            eq(courtCase.courtCaseNumber, number),
          ),
        );
      if (same)
        throw fieldError(
          'courtCaseNumber',
          'DUPLICATE',
          'This court case number is already recorded for the client.',
        );
      const [row] = await tx.db
        .insert(courtCase)
        .values({
          agencyId: actor.agencyId,
          caseId,
          clientPersonId: input.clientPersonId,
          courtCaseNumber: number,
          startOn: input.startOn,
          endOn: input.endOn ?? null,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      if (!row) throw new Error('Insert returned nothing');
      await this.record(tx, caseId, 'court.court-case-recorded', {
        courtCaseId: row.id,
        clientPersonId: row.clientPersonId,
      });
      return row;
    });
  }

  /** Increment 241: the Court Petition ID, attorneys, witness and other clients of a petition (If-Match). */
  updatePetition(
    actor: ActorContext,
    id: string,
    input: PetitionUpdateInput,
    caps: readonly string[],
    expectedVersion?: number,
  ) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(legalAction).where(eq(legalAction.id, id));
      if (!row) throw new NotFoundError('Petition not found');
      const ctx = await this.cases.context(tx, row.caseId);
      assertCanRecord(ctx, actor.userId, caps);
      assertVersion(row.version, expectedVersion, 'petition');
      if (row.status !== 'open') throw new InvalidTransitionError('This petition is no longer open.');
      const others = input.otherClientPersonIds;
      for (const o of others ?? []) {
        if (!ctx.members.some((m) => m.personId === o))
          throw fieldError(
            'otherClientPersonIds',
            'NOT_ON_CASE',
            'Choose other clients who are on this case.',
          );
        if (o === row.childPersonId)
          throw fieldError(
            'otherClientPersonIds',
            'IS_PETITION_CHILD',
            'A child the petition is for is not also another client.',
          );
      }
      const kept = row.details as Record<string, unknown>;
      const details: Record<string, unknown> = kept['groupId'] ? { groupId: kept['groupId'] } : {};
      for (const [k, v] of Object.entries(input.details ?? {}))
        if (typeof v === 'string' && v.trim()) details[k] = v.trim();
      const [updated] = await tx.db
        .update(legalAction)
        .set({
          docketNumber:
            input.docketNumber === undefined ? row.docketNumber : input.docketNumber.trim() || null,
          otherClientPersonIds: others ? [...new Set(others)] : row.otherClientPersonIds,
          details: input.details ? details : row.details,
          version: row.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(legalAction.id, id), eq(legalAction.version, row.version)))
        .returning();
      if (!updated) throw new ConcurrencyConflictError('Someone else changed this petition. Reload it.');
      await this.record(tx, row.caseId, 'court.petition-updated', {
        legalActionId: id,
        courtPetitionId: updated.docketNumber,
      });
      return updated;
    });
  }

  private record(tx: Tx, caseId: string, action: string, after: Record<string, unknown>) {
    return tx.audit({ action, entityType: SERVICE_CASE_RECORD, entityId: caseId, after });
  }
}
