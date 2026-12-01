import { type AccessLevel, ForbiddenError } from '@ccwis/contracts';
import { appUser } from '@ccwis/db';
import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { eq } from 'drizzle-orm';
import { UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import type { ActorAccess } from '../../../common/access-scope.js';
import { type AuthenticatedRequest, IS_PUBLIC } from '../../platform/platform.api.js';
import { type PermissionRequirement, REQUIRED_PERMISSION, satisfies } from '../authz.api.js';
import { grantsOf, unitTree } from './access-loader.js';

/**
 * Global guard after authentication (engineering-standard §6.4, PR1). Loads the user's effective
 * permissions from the database once per request and enforces the route's requirement.
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly uow: UnitOfWork,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const required = this.reflector.getAllAndOverride<PermissionRequirement>(REQUIRED_PERMISSION, targets);
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    const principal = req.principal;
    if (!principal) throw new ForbiddenError('No session');
    if (!required) throw new ForbiddenError('This action is not available.');
    if (!principal.permissions) {
      const loaded = await this.load(principal.agencyId, principal.userId, principal.roles);
      principal.permissions = loaded.levels;
      principal.access = loaded.access;
    }
    if (!satisfies(principal.permissions.get(required.key), required.level)) {
      throw new ForbiddenError('You do not have permission to do this.');
    }
    return true;
  }

  /** Permissions of the roles the user holds today (the authentication guard applied effective dates). */
  private async load(
    agencyId: string,
    userId: string,
    roles: readonly string[],
  ): Promise<{ levels: Map<string, AccessLevel>; access: ActorAccess }> {
    return this.uow.run({ agencyId, userId, correlationId: 'permission-load' }, async ({ db }) => {
      // Increment 134 (F2): the widest scope among the roles that grant the permission.
      const { levels, scopes } = await grantsOf(db, roles);
      const [user] = await db
        .select({ home: appUser.homeOrgUnitId })
        .from(appUser)
        .where(eq(appUser.id, userId));
      const access: ActorAccess = { homeOrgUnitId: user?.home ?? null, scopes, ...(await unitTree(db)) };
      return { levels, access };
    });
  }
}
