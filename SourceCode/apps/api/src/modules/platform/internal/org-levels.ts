import { ValidationError } from '@ccwis/contracts';
import { orgLevel, orgUnit } from '@ccwis/db';
import { Body, Controller, Get, Injectable, Put } from '@nestjs/common';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { PERMISSIONS, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, DEFAULT_ORG_LEVELS, type OrgLevel } from '../platform.api.js';

/** The agency's levels, highest first; the product default when the agency has defined none. */
export async function orgLevelsOf(tx: Tx): Promise<OrgLevel[]> {
  const rows = await tx.db
    .select({
      key: orgLevel.key,
      label: orgLevel.label,
      rank: orgLevel.rank,
      isAnchor: orgLevel.isAnchor,
      ownsCases: orgLevel.ownsCases,
    })
    .from(orgLevel)
    .where(isNull(orgLevel.deletedAt))
    .orderBy(asc(orgLevel.rank));
  return rows.length ? rows : [...DEFAULT_ORG_LEVELS];
}

const levelsSchema = z.object({
  levels: z
    .array(
      z.object({
        key: z
          .string()
          .trim()
          .regex(/^[a-z][a-z0-9-]{0,39}$/, 'Use lower-case letters, digits and dashes'),
        label: z.string().trim().min(1).max(60),
        isAnchor: z.boolean().default(false),
        ownsCases: z.boolean().default(false),
      }),
    )
    .min(2)
    .max(10),
});

/**
 * Increment 133 (F1): the agency's organisation levels (ADR-0002). The list is replaced as a whole,
 * highest level first. Exactly one level is the anchor (the area a user's or case's team belongs to,
 * the county by default) and at least one level owns cases. A level that units still use cannot be
 * removed. Levels are soft-deleted (DM8) and the change is audited.
 */
@Injectable()
export class OrgLevelsService {
  constructor(private readonly uow: UnitOfWork) {}

  list(actor: ActorContext): Promise<OrgLevel[]> {
    return this.uow.run(actor, (tx) => orgLevelsOf(tx));
  }

  replace(actor: ActorContext, body: unknown): Promise<OrgLevel[]> {
    const input = parseBody(levelsSchema, body);
    return this.uow.run(actor, async (tx) => {
      const keys = input.levels.map((l) => l.key);
      if (new Set(keys).size !== keys.length) throw new ValidationError('Each level needs its own key.');
      if (input.levels.filter((l) => l.isAnchor).length !== 1)
        throw new ValidationError('Mark exactly one level as the area level (the county by default).');
      if (!input.levels.some((l) => l.ownsCases))
        throw new ValidationError('Mark at least one level as the level cases belong to.');
      const used = await tx.db
        .selectDistinct({ level: orgUnit.level })
        .from(orgUnit)
        .where(isNull(orgUnit.deletedAt));
      const missing = used.map((u) => u.level).filter((l) => !keys.includes(l));
      if (missing.length)
        throw new ValidationError(`Units still use ${missing.join(', ')}: move or remove them first.`);
      const before = await orgLevelsOf(tx);
      const existing = await tx.db.select().from(orgLevel).where(isNull(orgLevel.deletedAt));
      for (const row of existing.filter((r) => !keys.includes(r.key)))
        await tx.db
          .update(orgLevel)
          .set({ deletedAt: tx.now, updatedBy: tx.actor.userId, updatedAt: tx.now, version: row.version + 1 })
          .where(eq(orgLevel.id, row.id));
      for (const [i, level] of input.levels.entries()) {
        const row = existing.find((r) => r.key === level.key);
        const values = {
          label: level.label,
          rank: i + 1,
          isAnchor: level.isAnchor,
          ownsCases: level.ownsCases,
        };
        if (row)
          await tx.db
            .update(orgLevel)
            .set({ ...values, updatedBy: tx.actor.userId, updatedAt: tx.now, version: row.version + 1 })
            .where(and(eq(orgLevel.id, row.id), eq(orgLevel.version, row.version)));
        else
          await tx.db.insert(orgLevel).values({
            ...values,
            agencyId: tx.actor.agencyId,
            key: level.key,
            createdBy: tx.actor.userId,
            updatedBy: tx.actor.userId,
          });
      }
      const after = await orgLevelsOf(tx);
      await tx.audit({
        action: 'platform.org-levels-replaced',
        entityType: 'platform.org-level',
        entityId: tx.actor.agencyId,
        before: { levels: before },
        after: { levels: after },
      });
      return after;
    });
  }
}

@Controller('org-levels')
export class OrgLevelsController {
  constructor(private readonly levels: OrgLevelsService) {}

  /** Everyone signed in may read the levels: the organisation pickers and paths name them. */
  @Get()
  @RequirePermission(PERMISSIONS.platformSessionRead, 'read')
  list(@CurrentActor() a: ActorContext) {
    return this.levels.list(a);
  }

  @Put()
  @RequirePermission(PERMISSIONS.platformOrgUnitManage, 'use')
  replace(@Body() body: unknown, @CurrentActor() a: ActorContext) {
    return this.levels.replace(a, body);
  }
}
