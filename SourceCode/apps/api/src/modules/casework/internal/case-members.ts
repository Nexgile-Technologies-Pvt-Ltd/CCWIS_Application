import { NotFoundError, ValidationError } from '@ccwis/contracts';
import { caseMember } from '@ccwis/db';
import { Body, Controller, Inject, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import {
  PERSON_DIRECTORY,
  type PersonDirectory,
  PROGRAM_ASSIGNMENTS,
  type ProgramAssignments,
} from '../../person/person.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertFamilyWorker, loadCase, members } from './casework.store.js';

/**
 * People on a service case, CJAMS parity (increment 99; In-Home Services "Persons" tab): the family
 * worker adds someone found or created in the person index — a sibling born, a new partner, a
 * relative moving in — with their roles, which also opens their program assignment; or records that
 * someone has left the household, with the reason. Both are audited.
 */
@Injectable()
export class CaseMembersService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PROGRAM_ASSIGNMENTS) private readonly programs: ProgramAssignments,
  ) {}

  add(actor: ActorContext, caseId: string, input: AddInput, caps: readonly string[]) {
    return this.work(actor, caseId, caps, (tx, row) => this.addIn(tx, row, input));
  }

  /** Adds a person to the case in the caller's transaction (increment 190: a completed quick card). */
  async addIn(tx: Tx, row: Awaited<ReturnType<typeof loadCase>>, input: AddInput): Promise<void> {
    const caseId = row.id;
    await assertCodes(tx, this.codes, [
      { field: 'roles', table: 'case-member-role', value: input.roles },
      { field: 'personRole', table: 'person-role', value: input.personRole },
    ]);
    if (!(await this.persons.summaries(tx, [input.personId])).length)
      throw new NotFoundError('Person not found');
    if ((await members(tx, caseId)).some((m) => m.personId === input.personId))
      throw new ValidationError('This person is already on the case.');
    await tx.db.insert(caseMember).values({
      agencyId: tx.actor.agencyId,
      caseId,
      personId: input.personId,
      roles: input.roles,
      personRole: input.personRole ?? null,
      createdBy: tx.actor.userId,
      updatedBy: tx.actor.userId,
    });
    await this.programs.open(tx, {
      recordType: 'casework.service-case',
      recordId: caseId,
      personIds: [input.personId],
      programArea: row.programArea,
      subProgramArea: row.subProgramArea,
    });
    await tx.audit({
      action: 'casework.member-added',
      entityType: SERVICE_CASE_RECORD,
      entityId: caseId,
      after: input,
    });
  }

  /** The person has left the household: they come off the case; their history stays. */
  end(actor: ActorContext, caseId: string, personId: string, reason: string, caps: readonly string[]) {
    return this.work(actor, caseId, caps, async (tx) => {
      const [m] = await tx.db
        .select()
        .from(caseMember)
        .where(
          and(eq(caseMember.caseId, caseId), eq(caseMember.personId, personId), isNull(caseMember.deletedAt)),
        );
      if (!m) throw new ValidationError('That person is not on this case.');
      const others = (await members(tx, caseId)).filter((x) => x.personId !== personId);
      if (!others.some((x) => x.roles.includes('child')))
        throw new ValidationError('A service case keeps at least one child; close the case instead.');
      await tx.db
        .update(caseMember)
        .set({ deletedAt: tx.now, version: m.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
        .where(eq(caseMember.id, m.id));
      await tx.audit({
        action: 'casework.member-ended',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: { personId, reason },
      });
    });
  }

  private work(
    actor: ActorContext,
    caseId: string,
    caps: readonly string[],
    fn: (tx: Tx, row: Awaited<ReturnType<typeof loadCase>>) => Promise<void>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, caseId);
      assertFamilyWorker(row, actor.userId, caps);
      if (row.status !== 'open') throw new ValidationError('The case is not open.');
      await fn(tx, row);
      return { id: caseId };
    });
  }
}

const code = z.string().trim().min(1).max(64);
export const AddBody = z.object({
  personId: z.string().uuid(),
  roles: z.array(code).min(1).max(10),
  /** Increment 143 (CJAMS Person Role): in-household or other. */
  personRole: code.optional(),
});
export type AddInput = z.infer<typeof AddBody>;
const EndBody = z.object({ reason: z.string().trim().min(5).max(2000) });

/** People on a service case (increment 99). */
@Controller('casework')
export class CaseMembersController {
  constructor(private readonly service: CaseMembersService) {}

  @Post('cases/:id/members')
  @RequirePermission('casework.case.use', 'use')
  add(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.add(a, id, parseBody(AddBody, b), capabilitiesOf(p.permissions));
  }

  @Post('cases/:id/members/:personId/end')
  @RequirePermission('casework.case.use', 'use')
  end(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('personId', ParseUUIDPipe) personId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.end(a, id, personId, parseBody(EndBody, b).reason, capabilitiesOf(p.permissions));
  }
}
