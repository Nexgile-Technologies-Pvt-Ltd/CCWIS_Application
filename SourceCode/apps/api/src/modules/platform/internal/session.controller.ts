import { phoneLine } from '@ccwis/contracts';
import { appUser, role, userRole } from '@ccwis/db';
import { Controller, Get, Inject } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { PERMISSIONS, RequirePermission } from '../../authz/authz.api.js';
import { type BrandingView, brandingOf } from './branding.js';
import {
  CurrentActor,
  CurrentPrincipal,
  ORG_UNITS,
  type OrgUnitReader,
  type Principal,
  TENANT_CALENDAR,
  type TenantCalendar,
} from '../platform.api.js';

export interface SessionView {
  readonly userId: string;
  readonly displayName: string;
  readonly agencyName: string;
  readonly roles: readonly string[];
  /** The UI hides what the server would refuse; the server still checks every request (PR1). */
  readonly permissions: Readonly<Record<string, string>>;
  /** The agency's IANA time zone: the UI's "today" defaults use it, as the server's checks do. */
  readonly timeZone: string;
  /** Increment 112 (user menu): what the signed-in user's menu shows about them. */
  readonly profile: {
    readonly email: string;
    readonly roleNames: readonly string[];
    /** The home unit and the units above it, e.g. "Demo County › SYN CPS Team 1". */
    readonly team: string | null;
    /** Increment 222 (Q12): the work phone with its extension, as the administrator recorded it. */
    readonly phone: string | null;
  };
  /** Increment 262: the agency's logo at the top left (the tenant branding setting); null shows the name. */
  readonly branding: BrandingView;
}

@Controller('platform/session')
export class SessionController {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(ORG_UNITS) private readonly units: OrgUnitReader,
  ) {}

  @Get()
  @RequirePermission(PERMISSIONS.platformSessionRead, 'read')
  async get(
    @CurrentPrincipal() principal: Principal,
    @CurrentActor() actor: ActorContext,
  ): Promise<SessionView> {
    return this.uow.run(actor, async (tx) => ({
      userId: principal.userId,
      displayName: principal.displayName,
      agencyName: principal.agencyName,
      roles: principal.roles,
      permissions: Object.fromEntries(principal.permissions ?? []),
      timeZone: await this.calendar.timeZone(tx),
      profile: await this.profile(tx, principal.userId),
      branding: await brandingOf(tx),
    }));
  }

  private async profile(tx: Tx, userId: string): Promise<SessionView['profile']> {
    const [user] = await tx.db
      .select({
        email: appUser.email,
        homeUnitId: appUser.homeOrgUnitId,
        phone: appUser.phone,
        phoneExtension: appUser.phoneExtension,
      })
      .from(appUser)
      .where(eq(appUser.id, userId));
    const roles = await tx.db
      .select({ name: role.name })
      .from(userRole)
      .innerJoin(role, eq(role.id, userRole.roleId))
      .where(eq(userRole.userId, userId))
      .orderBy(asc(role.name));
    const units = await this.units.all(tx);
    const byId = new Map(units.map((u) => [u.id, u]));
    const path: string[] = [];
    // The team and the units above it, stopping at the area level (the county by default; increment
    // 133: the agency's anchor level); the levels above it add little.
    const levels = await this.units.levels(tx);
    const anchorRank = levels.find((l) => l.isAnchor)?.rank ?? 3;
    const rankOf = (key: string) => levels.find((l) => l.key === key)?.rank ?? Number.MAX_SAFE_INTEGER;
    for (let u = user?.homeUnitId ? byId.get(user.homeUnitId) : undefined; u;) {
      path.unshift(u.name);
      if (rankOf(u.level) <= anchorRank) break;
      u = u.parentId ? byId.get(u.parentId) : undefined;
    }
    return {
      email: user?.email ?? '',
      roleNames: [...new Set(roles.map((r) => r.name))],
      team: path.length ? path.join(' › ') : null,
      phone: phoneLine(user?.phone, user?.phoneExtension),
    };
  }
}
