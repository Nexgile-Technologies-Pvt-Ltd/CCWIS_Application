import { InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import { Body, Controller, Inject, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission } from '../../authz/authz.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { CurrentActor } from '../../platform/platform.api.js';
import { loadReport, participantsOf } from './report.store.js';

/** Increment 125: the labelling lives in the person module, shared with the service case. */
export {
  labelledRelationships as reportRelationships,
  type LabelledRelationship as ReportRelationship,
} from '../../person/person.api.js';

const RelationshipBody = z.object({
  personAId: z.string().uuid(),
  personBId: z.string().uuid(),
  type: z.string().trim().min(1).max(64),
  isCaregiver: z.boolean().default(false),
});

/**
 * CJAMS intake Relationship tab (increment 114): the worker picks a person and records what each
 * other person is to them ("A is <type> of B", with "Is caregiver?"). Setting a pair again replaces
 * the earlier relationship. Both people must be on the report, which must still be open.
 */
@Injectable()
export class ReportRelationshipsService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
  ) {}

  set(actor: ActorContext, reportId: string, body: unknown) {
    const input = parseBody(RelationshipBody, body);
    return this.uow.run(actor, async (tx) => {
      const row = await loadReport(tx, reportId);
      if (!['draft', 'returned', 'pending-approval'].includes(row.status))
        throw new InvalidTransitionError('This report has been decided and can no longer be changed.');
      await assertCodes(tx, this.codes, [{ field: 'type', table: 'relationship-type', value: input.type }]);
      const onReport = new Set((await participantsOf(tx, reportId)).map((p) => p.personId));
      if (!onReport.has(input.personAId) || !onReport.has(input.personBId))
        throw new ValidationError('Both people must be on the report.');
      const rel = await this.persons.setRelationship(
        tx,
        input.personAId,
        input.personBId,
        input.type,
        input.isCaregiver,
      );
      await tx.audit({
        action: 'intake.relationship-recorded',
        entityType: 'intake.report',
        entityId: reportId,
        after: rel,
      });
      // Increment 149: CJAMS warns when the caregiver has no marital status; the save stands.
      const warnings = input.isCaregiver ? await this.persons.caregiverWarnings(tx, [input.personAId]) : [];
      return { id: rel.id, warnings };
    });
  }
}

@Controller('intake/reports')
export class ReportRelationshipsController {
  constructor(private readonly relationships: ReportRelationshipsService) {}

  @Post(':id/relationships')
  @RequirePermission('intake.report.use', 'use')
  set(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentActor() a: ActorContext) {
    return this.relationships.set(a, id, body);
  }
}
