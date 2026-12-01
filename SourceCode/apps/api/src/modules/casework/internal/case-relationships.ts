import { ValidationError } from '@ccwis/contracts';
import { Body, Controller, Inject, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertFamilyWorker, loadCase, members } from './casework.store.js';

const RelationshipBody = z.object({
  personAId: z.string().uuid(),
  personBId: z.string().uuid(),
  type: z.string().trim().min(1).max(64),
  isCaregiver: z.boolean().default(false),
});

/**
 * Increment 125 (CJAMS service case Relationship tab): the family worker records what each person
 * on the case is to another ("A is <type> of B", with "Is caregiver?"), as on the intake. The
 * relationship belongs to the people, so it shows on their other reports and cases too. Audited.
 */
@Injectable()
export class CaseRelationshipsService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
  ) {}

  set(actor: ActorContext, caseId: string, body: unknown, caps: readonly string[]) {
    const input = parseBody(RelationshipBody, body);
    return this.uow.run(actor, async (tx) => {
      assertFamilyWorker(await loadCase(tx, caseId), actor.userId, caps);
      await assertCodes(tx, this.codes, [{ field: 'type', table: 'relationship-type', value: input.type }]);
      if (input.personAId === input.personBId) throw new ValidationError('Choose two different people.');
      const onCase = new Set((await members(tx, caseId)).map((m) => m.personId));
      if (!onCase.has(input.personAId) || !onCase.has(input.personBId))
        throw new ValidationError('Both people must be on the case.');
      const rel = await this.persons.setRelationship(
        tx,
        input.personAId,
        input.personBId,
        input.type,
        input.isCaregiver,
      );
      await tx.audit({
        action: 'casework.relationship-recorded',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: rel,
      });
      // Increment 149: CJAMS warns when the caregiver has no marital status; the save stands.
      const warnings = input.isCaregiver ? await this.persons.caregiverWarnings(tx, [input.personAId]) : [];
      return { id: rel.id, warnings };
    });
  }
}

/** The service case Relationship tab (increment 125). */
@Controller('casework/cases')
export class CaseRelationshipsController {
  constructor(private readonly relationships: CaseRelationshipsService) {}

  @Post(':id/relationships')
  @RequirePermission('casework.case.use', 'use')
  set(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.relationships.set(a, id, body, capabilitiesOf(p.permissions));
  }
}
