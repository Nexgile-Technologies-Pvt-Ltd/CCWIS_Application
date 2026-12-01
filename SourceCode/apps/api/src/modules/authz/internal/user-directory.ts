import { NotFoundError } from '@ccwis/contracts';
import { appUser, role, rolePermission, userRole } from '@ccwis/db';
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
  Query,
} from '@nestjs/common';
import { and, asc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { z } from 'zod';
import { assertVersion, parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  anchorLevel,
  CurrentActor,
  ORG_UNITS,
  type OrgUnitReader,
  placeOf,
} from '../../platform/platform.api.js';
import {
  PERMISSIONS,
  RequirePermission,
  type UserDirectory,
  type UserProfileRef,
  type UserRef,
} from '../authz.api.js';

/** Who holds a capability (for assignment pickers) and display names for ids. */
@Injectable()
export class DbUserDirectory implements UserDirectory {
  constructor(@Inject(ORG_UNITS) private readonly units: OrgUnitReader) {}

  async withCapability(tx: Tx, permissionKey: string): Promise<UserRef[]> {
    const rows = await tx.db
      .selectDistinct({ id: appUser.id, displayName: appUser.displayName, homeUnitId: appUser.homeOrgUnitId })
      .from(appUser)
      .innerJoin(userRole, eq(userRole.userId, appUser.id))
      .innerJoin(role, eq(role.id, userRole.roleId))
      .innerJoin(rolePermission, eq(rolePermission.roleId, role.id))
      .where(
        and(
          eq(rolePermission.permissionKey, permissionKey),
          ne(rolePermission.level, 'none'),
          ne(rolePermission.level, 'read'),
          eq(appUser.status, 'active'),
          isNull(appUser.deletedAt),
        ),
      )
      .orderBy(asc(appUser.displayName));
    // Increment 111 (CJAMS assign modal "Unit"): each user's team and county.
    const units = await this.units.all(tx);
    const anchor = anchorLevel(await this.units.levels(tx));
    const roles = await this.roleNames(
      tx,
      rows.map((r) => r.id),
    );
    return rows.map((r) => ({
      ...r,
      ...placeOf(units, r.homeUnitId, anchor),
      roles: roles.get(r.id)?.names ?? [],
      roleKeys: roles.get(r.id)?.keys ?? [],
    }));
  }

  /**
   * Increment 145 (CJAMS "TYPE OF WORKER"): each user's role names, alphabetical; increment 165:
   * and their keys (the workload view's caseload standard is configured by role key).
   */
  private async roleNames(
    tx: Tx,
    ids: readonly string[],
  ): Promise<Map<string, { names: string[]; keys: string[] }>> {
    const byUser = new Map<string, { names: string[]; keys: string[] }>();
    if (!ids.length) return byUser;
    const rows = await tx.db
      .selectDistinct({ userId: userRole.userId, name: role.name, key: role.key })
      .from(userRole)
      .innerJoin(role, eq(role.id, userRole.roleId))
      .where(inArray(userRole.userId, [...ids]))
      .orderBy(asc(role.name));
    for (const r of rows) {
      const u = byUser.get(r.userId) ?? { names: [], keys: [] };
      u.names.push(r.name);
      u.keys.push(r.key);
      byUser.set(r.userId, u);
    }
    return byUser;
  }

  /** Increment 133 (F1): a user's home unit (the team a case they are assigned takes). */
  async homeUnit(tx: Tx, userId: string): Promise<string | null> {
    const [row] = await tx.db
      .select({ unit: appUser.homeOrgUnitId })
      .from(appUser)
      .where(eq(appUser.id, userId));
    return row?.unit ?? null;
  }

  async names(tx: Tx, ids: readonly string[]): Promise<Record<string, string>> {
    const unique = [...new Set(ids)].filter(Boolean);
    if (unique.length === 0) return {};
    const rows = await tx.db
      .select({ id: appUser.id, name: appUser.displayName })
      .from(appUser)
      .where(inArray(appUser.id, unique));
    return Object.fromEntries(rows.map((r) => [r.id, r.name]));
  }

  /** Increment 150 (CJAMS notes "Entered by"): each user's name, team and role names. */
  async profiles(tx: Tx, ids: readonly string[]): Promise<Record<string, UserProfileRef>> {
    const unique = [...new Set(ids)].filter(Boolean);
    if (unique.length === 0) return {};
    const rows = await tx.db
      .select({
        id: appUser.id,
        name: appUser.displayName,
        email: appUser.email,
        phone: appUser.phone,
        phoneExtension: appUser.phoneExtension,
        homeUnitId: appUser.homeOrgUnitId,
        role: role.name,
      })
      .from(appUser)
      .leftJoin(userRole, eq(userRole.userId, appUser.id))
      .leftJoin(role, eq(role.id, userRole.roleId))
      .where(inArray(appUser.id, unique));
    const units = await this.units.all(tx);
    // Increment 152: the user's county (area level) too, for the CJAMS ASSIGNMENTS "Local Department".
    const anchor = anchorLevel(await this.units.levels(tx));
    const out: Record<
      string,
      {
        name: string;
        email: string | null;
        phone: string | null;
        phoneExtension: string | null;
        unit: string | null;
        county: string | null;
        roles: string[];
      }
    > = {};
    for (const r of rows) {
      const p = (out[r.id] ??= {
        name: r.name,
        email: r.email || null,
        // Increment 222 (Q12): the number alone, so it pre-fills phone fields; the extension apart.
        phone: r.phone ?? null,
        phoneExtension: r.phoneExtension ?? null,
        ...placeOf(units, r.homeUnitId, anchor),
        roles: [],
      });
      if (r.role && !p.roles.includes(r.role)) p.roles.push(r.role);
    }
    return out;
  }

  /** Increment 111: every active user with their roles and home unit, for the administrator. */
  async staff(tx: Tx) {
    const rows = await tx.db
      .select({
        id: appUser.id,
        displayName: appUser.displayName,
        homeUnitId: appUser.homeOrgUnitId,
        // Increment 222 (Q12): the administrator edits the work phone on this list.
        phone: appUser.phone,
        phoneExtension: appUser.phoneExtension,
        version: appUser.version,
        role: role.name,
      })
      .from(appUser)
      .leftJoin(userRole, eq(userRole.userId, appUser.id))
      .leftJoin(role, eq(role.id, userRole.roleId))
      .where(and(eq(appUser.status, 'active'), isNull(appUser.deletedAt)))
      .orderBy(asc(appUser.displayName));
    type StaffRow = Omit<(typeof rows)[number], 'role'> & { roles: string[] };
    const byId = new Map<string, StaffRow>();
    for (const { role: roleName, ...r } of rows) {
      const u = byId.get(r.id) ?? { ...r, roles: [] };
      if (roleName && !u.roles.includes(roleName)) u.roles.push(roleName);
      byId.set(r.id, u);
    }
    return [...byId.values()];
  }

  /** Increment 111: sets (or clears) a user's home unit; the unit must exist in the tenant. */
  async setHomeUnit(tx: Tx, userId: string, unitId: string | null, expected?: number): Promise<void> {
    if (unitId && !(await this.units.all(tx)).some((u) => u.id === unitId))
      throw new NotFoundError('The unit was not found.');
    const [user] = await tx.db
      .select({ homeUnitId: appUser.homeOrgUnitId, version: appUser.version })
      .from(appUser)
      .where(and(eq(appUser.id, userId), isNull(appUser.deletedAt)));
    if (!user) throw new NotFoundError('The user was not found.');
    assertVersion(user.version, expected, 'user'); // Increment 132 (F4 phase 1)
    const [saved] = await tx.db
      .update(appUser)
      .set({
        homeOrgUnitId: unitId,
        updatedBy: tx.actor.userId,
        updatedAt: tx.now,
        version: user.version + 1,
      })
      .where(and(eq(appUser.id, userId), eq(appUser.version, user.version)))
      .returning({ id: appUser.id });
    if (!saved) assertVersion(user.version + 1, user.version, 'user'); // changed between read and write
    await tx.audit({
      action: 'authz.user-home-unit-set',
      entityType: 'authz.user',
      entityId: userId,
      before: { homeOrgUnitId: user.homeUnitId },
      after: { homeOrgUnitId: unitId },
    });
  }
}

@Controller('users')
export class UserDirectoryController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly users: DbUserDirectory,
  ) {}

  /** Assignment pickers: users who can work a capability, e.g. `investigation.case.use`. */
  @Get()
  @RequirePermission('platform.session.read', 'read')
  list(@Query() query: unknown, @CurrentActor() actor: ActorContext): Promise<UserRef[]> {
    const { capability } = parseBody(z.object({ capability: z.string().regex(/^[a-z.-]+$/) }), query);
    return this.uow.run(actor, (tx) => this.users.withCapability(tx, capability));
  }

  /** Increment 111: the staff list with roles and home units (administration). */
  @Get('staff')
  @RequirePermission(PERMISSIONS.platformOrgUnitManage, 'use')
  staff(@CurrentActor() actor: ActorContext) {
    return this.uow.run(actor, (tx) => this.users.staff(tx));
  }

  /** Increment 111: puts a user in a team (or another unit), or clears it with null. */
  @Put(':id/home-unit')
  @RequirePermission(PERMISSIONS.platformOrgUnitManage, 'use')
  async setHomeUnit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    const { orgUnitId } = parseBody(z.object({ orgUnitId: z.string().uuid().nullable() }), body);
    const expected = parseIfMatch(ifMatch);
    await this.uow.run(actor, (tx) => this.users.setHomeUnit(tx, id, orgUnitId, expected));
    return { id, orgUnitId };
  }
}
