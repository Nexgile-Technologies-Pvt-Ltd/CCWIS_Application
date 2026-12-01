import { NotFoundError, ValidationError } from '@ccwis/contracts';
import { appUser, orgUnit } from '@ccwis/db';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Inject,
  Injectable,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { and, asc, count, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { assertVersion, parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { PERMISSIONS, RequirePermission } from '../../authz/authz.api.js';
import {
  CurrentActor,
  type OrgLevel,
  ORG_UNITS,
  type OrgUnitReader,
  type OrgUnitView,
} from '../platform.api.js';
import { orgLevelsOf } from './org-levels.js';

const ENTITY = 'platform.org-unit';

@Injectable()
export class DbOrgUnitReader implements OrgUnitReader {
  async all(tx: Tx): Promise<OrgUnitView[]> {
    return tx.db
      .select({ id: orgUnit.id, parentId: orgUnit.parentId, level: orgUnit.level, name: orgUnit.name })
      .from(orgUnit)
      .where(isNull(orgUnit.deletedAt))
      .orderBy(asc(orgUnit.name));
  }

  levels(tx: Tx): Promise<OrgLevel[]> {
    return orgLevelsOf(tx);
  }
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  level: z.string().trim().min(1).max(40),
  parentId: z.string().uuid().nullable().default(null),
});
const renameSchema = z.object({ name: z.string().trim().min(1).max(120) });

/**
 * Organisation units (increment 111): the agency's hierarchy (increment 133: of its own levels, by default state, region, county, office and
 * team (unit) that users belong to. A unit sits below a unit of a higher level; levels may be
 * skipped (a team directly under a county). Removing a unit is a soft delete, allowed only when no
 * unit sits below it and no user has it as their home unit.
 */
@Injectable()
export class OrgUnitsService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(ORG_UNITS) private readonly reader: OrgUnitReader,
  ) {}

  /** Increment 132 (F4 phase 1): the administrator's list carries each unit's version for If-Match. */
  list(actor: ActorContext) {
    return this.uow.run(actor, (tx) =>
      tx.db
        .select({
          id: orgUnit.id,
          parentId: orgUnit.parentId,
          level: orgUnit.level,
          name: orgUnit.name,
          /** Increment 262: the official code (for example a county's FIPS code), or null. */
          code: orgUnit.code,
          version: orgUnit.version,
        })
        .from(orgUnit)
        .where(isNull(orgUnit.deletedAt))
        .orderBy(asc(orgUnit.name)),
    );
  }

  create(actor: ActorContext, body: unknown) {
    const input = parseBody(createSchema, body);
    return this.uow.run(actor, async (tx) => {
      const units = await this.reader.all(tx);
      // Increment 133: the agency's levels decide what may sit below what (was a fixed list).
      const levels = await this.reader.levels(tx);
      const rank = (key: string) => levels.find((l) => l.key === key)?.rank ?? -1;
      const label = (key: string) => levels.find((l) => l.key === key)?.label.toLowerCase() ?? key;
      if (rank(input.level) < 0)
        throw new ValidationError(`${input.level} is not one of the agency's organisation levels.`);
      const top = input.level === levels[0]?.key;
      const parent = input.parentId ? units.find((u) => u.id === input.parentId) : null;
      if (input.parentId && !parent) throw new NotFoundError('The parent unit was not found.');
      if (top && parent) throw new ValidationError(`A ${label(input.level)} has no parent unit.`);
      if (!top && !parent) throw new ValidationError('Choose the unit this one belongs to.');
      if (parent && rank(parent.level) >= rank(input.level))
        throw new ValidationError(`A ${label(input.level)} cannot sit below a ${label(parent.level)}.`);
      const name = input.name.toLowerCase();
      if (units.some((u) => u.parentId === input.parentId && u.name.toLowerCase() === name))
        throw new ValidationError(`There is already a unit named ${input.name} here.`);
      const [row] = await tx.db
        .insert(orgUnit)
        .values({
          agencyId: tx.actor.agencyId,
          parentId: input.parentId,
          level: input.level,
          name: input.name,
          createdBy: tx.actor.userId,
          updatedBy: tx.actor.userId,
        })
        .returning({ id: orgUnit.id });
      const id = row!.id;
      await tx.audit({ action: 'platform.org-unit-created', entityType: ENTITY, entityId: id, after: input });
      return { id };
    });
  }

  rename(actor: ActorContext, id: string, body: unknown, expected?: number) {
    const input = parseBody(renameSchema, body);
    return this.uow.run(actor, async (tx) => {
      const unit = await this.find(tx, id);
      assertVersion(unit.version, expected, 'unit');
      const [saved] = await tx.db
        .update(orgUnit)
        .set({ name: input.name, updatedBy: tx.actor.userId, updatedAt: tx.now, version: unit.version + 1 })
        .where(and(eq(orgUnit.id, id), eq(orgUnit.version, unit.version)))
        .returning({ id: orgUnit.id });
      if (!saved) assertVersion(unit.version + 1, unit.version, 'unit'); // changed between read and write
      await tx.audit({
        action: 'platform.org-unit-renamed',
        entityType: ENTITY,
        entityId: id,
        before: { name: unit.name },
        after: input,
      });
      return { id };
    });
  }

  remove(actor: ActorContext, id: string) {
    return this.uow.run(actor, async (tx) => {
      const unit = await this.find(tx, id);
      const [children] = await tx.db
        .select({ n: count() })
        .from(orgUnit)
        .where(and(eq(orgUnit.parentId, id), isNull(orgUnit.deletedAt)));
      if (Number(children?.n ?? 0) > 0) throw new ValidationError('Remove the units below it first.');
      const [members] = await tx.db
        .select({ n: count() })
        .from(appUser)
        .where(and(eq(appUser.homeOrgUnitId, id), isNull(appUser.deletedAt)));
      if (Number(members?.n ?? 0) > 0)
        throw new ValidationError('Move the users in this unit to another unit first.');
      await tx.db
        .update(orgUnit)
        .set({ deletedAt: tx.now, updatedBy: tx.actor.userId, updatedAt: tx.now, version: unit.version + 1 })
        .where(eq(orgUnit.id, id));
      await tx.audit({
        action: 'platform.org-unit-removed',
        entityType: ENTITY,
        entityId: id,
        before: { name: unit.name },
      });
      return { id };
    });
  }

  private async find(tx: Tx, id: string) {
    const [unit] = await tx.db
      .select({ name: orgUnit.name, version: orgUnit.version })
      .from(orgUnit)
      .where(and(eq(orgUnit.id, id), isNull(orgUnit.deletedAt)));
    if (!unit) throw new NotFoundError('The unit was not found.');
    return unit;
  }
}

@Controller('org-units')
export class OrgUnitsController {
  constructor(private readonly units: OrgUnitsService) {}

  /** Everyone signed in may read the structure: pickers show each user's team. */
  @Get()
  @RequirePermission(PERMISSIONS.platformSessionRead, 'read')
  list(@CurrentActor() a: ActorContext) {
    return this.units.list(a);
  }

  @Post()
  @RequirePermission(PERMISSIONS.platformOrgUnitManage, 'use')
  create(@Body() body: unknown, @CurrentActor() a: ActorContext) {
    return this.units.create(a, body);
  }

  @Put(':id')
  @RequirePermission(PERMISSIONS.platformOrgUnitManage, 'use')
  rename(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentActor() a: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.units.rename(a, id, body, parseIfMatch(ifMatch));
  }

  @Delete(':id')
  @RequirePermission(PERMISSIONS.platformOrgUnitManage, 'use')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() a: ActorContext) {
    return this.units.remove(a, id);
  }
}
