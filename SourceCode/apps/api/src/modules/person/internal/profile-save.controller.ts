import { MERGED_READ_ONLY } from './merged-person.js';
import { ConcurrencyConflictError, InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { person } from '@ccwis/db';
import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Injectable,
  Param,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission } from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { CurrentActor, TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { detailsOf } from './person-details.js';
import { ProfileBody, type ProfileInput } from './profile-body.js';
import { allProfileRules } from './profile-rules.js';
import { applyProfile, type ProfileDeps } from './profile-save.js';

/**
 * Saving the whole CJAMS person profile in one step (increment 149): demographics, the CJAMS
 * questions and flags, the coded physical description, marital status and the four worker-safety
 * answers. Optimistic concurrency on the person version (If-Match); audited.
 */
@Injectable()
export class ProfileSaveService {
  private readonly deps: ProfileDeps;
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CODE_TABLE_READER) codes: CodeTableReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TENANT_CALENDAR) calendar: TenantCalendar,
  ) {
    this.deps = { codes, defs, calendar };
  }

  save(actor: ActorContext, id: string, expectedVersion: number, input: ProfileInput) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db
        .select()
        .from(person)
        .where(and(eq(person.id, id), isNull(person.deletedAt)));
      if (!row) throw new NotFoundError('Person not found');
      if (row.sealedAt) throw new InvalidTransitionError('This record is sealed and cannot be changed.');
      if (row.mergedIntoId) throw new InvalidTransitionError(MERGED_READ_ONLY);
      if (row.version !== expectedVersion)
        throw new ConcurrencyConflictError('Someone else changed this person. Reload and try again.');
      const updated = await applyProfile(tx, this.deps, row, input, 'update');
      await tx.audit({
        action: 'person.profile-saved',
        entityType: 'person',
        entityId: id,
        before: profileAudit(row),
        after: profileAudit(updated),
      });
      return { id, version: updated.version };
    });
  }

  rules(actor: ActorContext) {
    return this.uow.run(actor, (tx) => allProfileRules(tx, this.defs));
  }
}

/** What the audit keeps of a profile save (no free-text reasons beyond the CJAMS fields). */
function profileAudit(row: typeof person.$inferSelect) {
  return {
    givenName: row.givenName,
    familyName: row.familyName,
    birthDate: row.birthDate,
    sex: row.sex,
    races: row.races,
    ethnicity: row.ethnicity,
    priorAdoption: row.priorAdoption,
    priorGuardianship: row.priorGuardianship,
    deathDate: row.deathDate,
    ...detailsOf(row),
  };
}

@Controller('persons')
export class ProfileSaveController {
  constructor(private readonly profiles: ProfileSaveService) {}

  @Put(':id/profile')
  @RequirePermission('person.person.use', 'use')
  save(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
  ) {
    return this.profiles.save(a, id, parseIfMatch(ifMatch), parseBody(ProfileBody, b));
  }
}

/** The profile rules for every age group, so the page marks required and disabled questions. */
@Controller('person')
export class ProfileRulesController {
  constructor(private readonly profiles: ProfileSaveService) {}

  @Get('profile-rules')
  @RequirePermission('person.person.read', 'read')
  rules(@CurrentActor() a: ActorContext) {
    return this.profiles.rules(a);
  }
}
