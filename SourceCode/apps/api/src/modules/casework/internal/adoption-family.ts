import { ConcurrencyConflictError, InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { adoption } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertFamilyWorker, loadCase } from './casework.store.js';

export interface AdoptiveFamilyInput {
  readonly maritalStatus?: string | null | undefined;
  readonly relationship?: readonly string[] | undefined;
  readonly jurisdiction?: string | null | undefined;
}

/**
 * Facts about the adoptive family for AFCARS 1355.44(h)(1), (h)(2) and (h)(13) (increment 38):
 * recorded from the family's selection until the link is broken.
 */
@Injectable()
export class AdoptionFamilyFacts {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  save(
    actor: ActorContext,
    id: string,
    input: AdoptiveFamilyInput,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(adoption).where(eq(adoption.id, id));
      if (!row) throw new NotFoundError('Adoption not found');
      assertFamilyWorker(await loadCase(tx, row.caseId), actor.userId, caps);
      if (!['matched', 'placed', 'finalised'].includes(row.status) || row.breakStatus === 'approved')
        throw new InvalidTransitionError('Record the adoptive family once it is selected.');
      assertVersion(row.version, expected, 'adoption');
      await assertCodes(tx, this.codes, [
        { field: 'maritalStatus', table: 'adoptive-marital-status', value: input.maritalStatus ?? null },
        { field: 'relationship', table: 'adoptive-relationship', value: [...(input.relationship ?? [])] },
        { field: 'jurisdiction', table: 'adoption-jurisdiction', value: input.jurisdiction ?? null },
      ]);
      const [updated] = await tx.db
        .update(adoption)
        .set({
          adoptiveMaritalStatus: input.maritalStatus ?? null,
          adoptiveRelationship: [...new Set(input.relationship ?? [])],
          adoptionJurisdiction: input.jurisdiction ?? null,
          version: row.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(adoption.id, id), eq(adoption.version, row.version)))
        .returning();
      if (!updated) throw new ConcurrencyConflictError('Someone else changed this adoption. Reload it.');
      await tx.audit({
        action: 'casework.adoptive-family-recorded',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.caseId,
        after: { adoptionId: id },
      });
      return updated;
    });
  }
}
