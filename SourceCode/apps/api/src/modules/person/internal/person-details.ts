import { ConcurrencyConflictError, NotFoundError } from '@ccwis/contracts';
import { person } from '@ccwis/db';
import { Body, Controller, Headers, Inject, Injectable, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission } from '../../authz/authz.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { CurrentActor } from '../../platform/platform.api.js';
import { photoOf } from './person-photo.js';

type PersonRow = typeof person.$inferSelect;

/** The CJAMS profile fields added in increment 88, as the profile view returns them. */
export function detailsOf(row: PersonRow) {
  return {
    namePrefix: row.namePrefix,
    nameSuffix: row.nameSuffix,
    deathDateEstimated: row.deathDateEstimated,
    secondaryLanguage: row.secondaryLanguage,
    maritalStatus: row.maritalStatus,
    maritalComment: row.maritalComment,
    usCitizen: row.usCitizen,
    citizenship: row.citizenship,
    nationality: row.nationality,
    religion: row.religion,
    occupation: row.occupation,
    physical: (row.physical ?? null) as Record<string, string | number | null> | null,
    // Increment 149 (CJAMS person profile).
    middleName: row.middleName,
    motherMarried: row.motherMarried,
    icwaInquiry: row.icwaInquiry,
    icwaUnderDefinition: row.icwaUnderDefinition,
    icwaMembership: row.icwaMembership,
    icwaTribeName: row.icwaTribeName,
    icwaLegalNotice: row.icwaLegalNotice,
    icwaNotifiedOn: row.icwaNotifiedOn,
    secondaryCitizenship: row.secondaryCitizenship,
    sexOffenderChecked: row.sexOffenderChecked,
    judiciaryCaseSearch: row.judiciaryCaseSearch,
    safeHavenBaby: row.safeHavenBaby,
    birthMatch: row.birthMatch,
    substanceExposedNewborn: row.substanceExposedNewborn,
    senHistory: (row.senHistory ?? []) as { value: boolean; on: string; by: string }[],
    senSubstanceClass: row.senSubstanceClass,
    // Increment 214 (C-2.1, Q8): the current living arrangement and the on-screen Person ID.
    livingArrangement: row.livingArrangement,
    livingArrangementDescription: row.livingArrangementDescription,
    personNumberSeq: row.personNumberSeq,
  };
}

/** Increment 214: the profile view's details with the photo, for a viewer who may see person photos. */
export function profileExtras(row: PersonRow, caps: readonly string[]) {
  return { ...detailsOf(row), photoDocumentId: photoOf(row, caps) };
}

const short = (max: number) => z.string().trim().max(max).nullable();
const code = z.string().trim().min(1).max(64).nullable();
const DetailsBody = z
  .object({
    namePrefix: short(20),
    nameSuffix: short(20),
    deathDateEstimated: z.boolean(),
    secondaryLanguage: code,
    maritalStatus: code,
    maritalComment: short(500),
    usCitizen: code,
    citizenship: short(80),
    nationality: short(80),
    religion: short(80),
    occupation: short(120),
    physical: z
      .object({
        height: short(20),
        weight: short(20),
        hair: short(40),
        eyes: short(40),
        skin: short(40),
        build: short(40),
        marks: short(300),
        glasses: short(10),
      })
      .partial()
      .strict()
      .nullable(),
  })
  .partial()
  .strict();
type DetailsInput = z.infer<typeof DetailsBody>;

/**
 * More about a person (increment 88; CJAMS person profile): prefix and suffix, marital status
 * (CJAMS asks it of a caregiver), citizenship, nationality, religion, occupation, second language and
 * a physical description. Optimistic concurrency on the person version; audited.
 */
@Injectable()
export class PersonDetailsService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  update(actor: ActorContext, id: string, expectedVersion: number, input: DetailsInput) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db
        .select()
        .from(person)
        .where(and(eq(person.id, id), isNull(person.deletedAt)));
      if (!row) throw new NotFoundError('Person not found');
      if (row.version !== expectedVersion)
        throw new ConcurrencyConflictError('Someone else changed this person. Reload and try again.');
      await assertCodes(tx, this.codes, [
        { field: 'maritalStatus', table: 'marital-status', value: input.maritalStatus ?? null },
        { field: 'usCitizen', table: 'yes-no-unknown', value: input.usCitizen ?? null },
        { field: 'secondaryLanguage', table: 'language', value: input.secondaryLanguage ?? null },
      ]);
      const [updated] = await tx.db
        .update(person)
        .set({ ...input, version: row.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
        .where(and(eq(person.id, id), eq(person.version, row.version)))
        .returning();
      if (!updated)
        throw new ConcurrencyConflictError('Someone else changed this person. Reload and try again.');
      await tx.audit({
        action: 'person.details-updated',
        entityType: 'person',
        entityId: id,
        before: detailsOf(row),
        after: detailsOf(updated),
      });
      return { id, version: updated.version, ...detailsOf(updated) };
    });
  }
}

@Controller('persons')
export class PersonDetailsController {
  constructor(private readonly details: PersonDetailsService) {}

  @Put(':id/details')
  @RequirePermission('person.person.use', 'use')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
  ) {
    return this.details.update(a, id, parseIfMatch(ifMatch), parseBody(DetailsBody, b));
  }
}
/** Increment 173: the profile view's other read helpers. */
export { extendedCare } from './extended-care.js';
export { senView } from './person-sen.js';
