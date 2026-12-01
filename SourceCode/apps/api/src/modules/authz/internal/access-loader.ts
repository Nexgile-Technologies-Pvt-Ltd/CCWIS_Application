import type { AccessLevel } from '@ccwis/contracts';
import { appUser, orgLevel, orgUnit, role, rolePermission, userRole } from '@ccwis/db';
import { Injectable } from '@nestjs/common';
import { and, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import { type ActorAccess, type DataScope, widerScope } from '../../../common/access-scope.js';
import type { Db, Tx } from '../../../infrastructure/unit-of-work.js';
import { DEFAULT_ORG_LEVELS } from '../../platform/platform.api.js';
import { type AccessResolver, type RecipientAccess, satisfies } from '../authz.api.js';

type Units = ActorAccess['units'];

/** The agency's unit tree and area level, read once and shared by every user's access. */
export async function unitTree(db: Db): Promise<{ units: Units; anchorLevel: string }> {
  const units = await db
    .select({ id: orgUnit.id, parentId: orgUnit.parentId, level: orgUnit.level })
    .from(orgUnit)
    .where(isNull(orgUnit.deletedAt));
  const [anchor] = await db
    .select({ key: orgLevel.key })
    .from(orgLevel)
    .where(and(eq(orgLevel.isAnchor, true), isNull(orgLevel.deletedAt)));
  return {
    units: new Map(units.map((u) => [u.id, { parentId: u.parentId, level: u.level }])),
    anchorLevel: anchor?.key ?? DEFAULT_ORG_LEVELS.find((l) => l.isAnchor)!.key,
  };
}

/**
 * Permission levels and data scopes of a set of roles (increment 134: the widest scope among the
 * roles that grant a permission). Shared by the permission guard and the recipient resolver.
 */
export async function grantsOf(
  db: Db,
  roles: readonly string[],
): Promise<{ levels: Map<string, AccessLevel>; scopes: Map<string, DataScope> }> {
  const rows = roles.length
    ? await db
        .select({
          key: rolePermission.permissionKey,
          level: rolePermission.level,
          scope: rolePermission.scope,
        })
        .from(rolePermission)
        .innerJoin(role, eq(role.id, rolePermission.roleId))
        .where(inArray(role.key, [...roles]))
    : [];
  const levels = new Map<string, AccessLevel>();
  const scopes = new Map<string, DataScope>();
  for (const { key, level, scope } of rows) {
    if (satisfies(level, levels.get(key) ?? 'none')) levels.set(key, level);
    if (level !== 'none') scopes.set(key, widerScope(scopes.get(key), scope));
  }
  return { levels, scopes };
}

/**
 * Increment 162: the access of users other than the actor, so a notification reaches only those
 * who may read its record (the record's own read rule runs with the recipient as the actor). Roles
 * follow their effective dates, as at sign-in; inactive or deleted users have no access.
 */
@Injectable()
export class DbAccessResolver implements AccessResolver {
  async forUsers(tx: Tx, userIds: readonly string[]): Promise<Map<string, RecipientAccess>> {
    const out = new Map<string, RecipientAccess>();
    const ids = [...new Set(userIds)].filter(Boolean);
    if (!ids.length) return out;
    const users = await tx.db
      .select({ id: appUser.id, email: appUser.email, home: appUser.homeOrgUnitId })
      .from(appUser)
      .where(and(inArray(appUser.id, ids), eq(appUser.status, 'active'), isNull(appUser.deletedAt)));
    if (!users.length) return out;
    const today = tx.now.toISOString().slice(0, 10);
    const held = await tx.db
      .select({ userId: userRole.userId, key: role.key })
      .from(userRole)
      .innerJoin(role, eq(role.id, userRole.roleId))
      .where(
        and(
          inArray(
            userRole.userId,
            users.map((u) => u.id),
          ),
          lte(userRole.effectiveFrom, today),
          or(isNull(userRole.effectiveTo), gte(userRole.effectiveTo, today)),
        ),
      );
    const tree = await unitTree(tx.db);
    for (const u of users) {
      const roles = held.filter((h) => h.userId === u.id).map((h) => h.key);
      const { levels, scopes } = await grantsOf(tx.db, roles);
      out.set(u.id, {
        userId: u.id,
        email: u.email,
        permissions: levels,
        access: { homeOrgUnitId: u.home, scopes, ...tree },
      });
    }
    return out;
  }

  async usersWithRole(tx: Tx, roleKey: string): Promise<string[]> {
    const today = tx.now.toISOString().slice(0, 10);
    const rows = await tx.db
      .selectDistinct({ id: appUser.id })
      .from(appUser)
      .innerJoin(userRole, eq(userRole.userId, appUser.id))
      .innerJoin(role, eq(role.id, userRole.roleId))
      .where(
        and(
          eq(role.key, roleKey),
          eq(appUser.status, 'active'),
          isNull(appUser.deletedAt),
          lte(userRole.effectiveFrom, today),
          or(isNull(userRole.effectiveTo), gte(userRole.effectiveTo, today)),
        ),
      );
    return rows.map((r) => r.id);
  }
}
