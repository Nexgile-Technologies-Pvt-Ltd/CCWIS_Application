import { NotFoundError, ValidationError } from '@ccwis/contracts';
import { appUser } from '@ccwis/db';
import { Body, Controller, Headers, Injectable, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { assertVersion, parseBody, parseIfMatch } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { CurrentActor } from '../../platform/platform.api.js';
import {
  PERMISSIONS,
  RequirePermission,
  type UserDeactivationBinding,
  type UserDeactivationListener,
} from '../authz.api.js';

const STATUSES = ['active', 'suspended', 'retired'] as const;
type UserStatus = (typeof STATUSES)[number];

/**
 * Increment 190 (KIN-32; CJAMS Kinship Navigator document "User Deactivation": a user no longer
 * available who still has an open worker assignment): the administrator deactivates (suspends or
 * retires) a user in the product, and every registered module hands that user's open work on in
 * the same transaction (casework: the case defaults to the supervisor and the worker assignment
 * ends; a departed supervisor's cases go to the next available supervisor). A state identity
 * provider feed would call `setStatus` too (a later adapter).
 */
@Injectable()
export class UserStatusService implements UserDeactivationBinding {
  private readonly listeners: UserDeactivationListener[] = [];

  addDeactivationListener(listener: UserDeactivationListener): void {
    this.listeners.push(listener);
  }

  async setStatus(tx: Tx, userId: string, status: UserStatus, expected?: number) {
    if (userId === tx.actor.userId && status !== 'active')
      throw new ValidationError('You cannot deactivate yourself.', [
        { field: 'status', code: 'SELF', message: 'Ask another administrator.' },
      ]);
    const [user] = await tx.db
      .select({ status: appUser.status, version: appUser.version })
      .from(appUser)
      .where(and(eq(appUser.id, userId), isNull(appUser.deletedAt)));
    if (!user) throw new NotFoundError('The user was not found.');
    assertVersion(user.version, expected, 'user');
    if (user.status === status) return { id: userId, status, version: user.version, handedOn: 0 };
    const [saved] = await tx.db
      .update(appUser)
      .set({ status, updatedBy: tx.actor.userId, updatedAt: tx.now, version: user.version + 1 })
      .where(and(eq(appUser.id, userId), eq(appUser.version, user.version)))
      .returning({ version: appUser.version });
    if (!saved) assertVersion(user.version + 1, user.version, 'user'); // changed between read and write
    let handedOn = 0;
    if (user.status === 'active')
      for (const l of this.listeners) handedOn += await l.userDeactivated(tx, userId);
    await tx.audit({
      action: status === 'active' ? 'authz.user-reactivated' : 'authz.user-deactivated',
      entityType: 'authz.user',
      entityId: userId,
      before: { status: user.status },
      after: { status, recordsHandedOn: handedOn },
    });
    return { id: userId, status, version: saved?.version ?? user.version + 1, handedOn };
  }
}

@Controller('users')
export class UserStatusController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly users: UserStatusService,
  ) {}

  /** Increment 190 (KIN-32): deactivates (suspended, retired) or reactivates a user. */
  @Put(':id/status')
  @RequirePermission(PERMISSIONS.platformOrgUnitManage, 'use')
  setStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    const { status } = parseBody(z.object({ status: z.enum(STATUSES) }), body);
    const expected = parseIfMatch(ifMatch);
    return this.uow.run(actor, (tx) => this.users.setStatus(tx, id, status, expected));
  }
}
