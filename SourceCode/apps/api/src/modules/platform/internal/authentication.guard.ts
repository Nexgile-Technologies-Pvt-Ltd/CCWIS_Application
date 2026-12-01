import { UnauthenticatedError } from '@ccwis/contracts';
import { agency, appUser, role, userRole } from '@ccwis/db';
import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { and, eq, gte, isNull, lte, or } from 'drizzle-orm';
import { APP_CONFIG, type AppConfig } from '../../../infrastructure/app-config.js';
import { UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  type AuthenticatedRequest,
  IS_PUBLIC,
  type Principal,
  SYSTEM_USER_ID,
  TOKEN_VERIFIER,
  type TokenVerifier,
} from '../platform.api.js';

/**
 * Global guard: every route needs a verified session unless marked @Public() (PR1).
 * The tenant is the deployment's agency (ADR-0001); the user must exist and be active in it.
 */
@Injectable()
export class AuthenticationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly uow: UnitOfWork,
    @Inject(TOKEN_VERIFIER) private readonly verifier: TokenVerifier,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = req.header('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) throw new UnauthenticatedError('Sign in to continue.');
    const { subject } = await this.verifier.verify(token);
    req.principal = await this.resolve(subject);
    return true;
  }

  private async resolve(subject: string): Promise<Principal> {
    const agencyId = this.config.TENANT_AGENCY_ID;
    const actor = { agencyId, userId: SYSTEM_USER_ID, correlationId: 'identity-lookup' };
    return this.uow.run(actor, async ({ db, now }) => {
      const today = now.toISOString().slice(0, 10);
      const [user] = await db
        .select()
        .from(appUser)
        .where(and(eq(appUser.subject, subject), isNull(appUser.deletedAt)));
      if (!user || user.status !== 'active')
        throw new UnauthenticatedError('This account is not active here.');
      const roles = await db
        .select({ key: role.key })
        .from(userRole)
        .innerJoin(role, eq(role.id, userRole.roleId))
        .where(
          and(
            eq(userRole.userId, user.id),
            lte(userRole.effectiveFrom, today),
            or(isNull(userRole.effectiveTo), gte(userRole.effectiveTo, today)),
          ),
        );
      const [tenant] = await db.select({ name: agency.name }).from(agency).where(eq(agency.id, agencyId));
      return {
        userId: user.id,
        agencyId,
        agencyName: tenant?.name ?? '',
        subject,
        displayName: user.displayName,
        roles: roles.map((r) => r.key),
      };
    });
  }
}
