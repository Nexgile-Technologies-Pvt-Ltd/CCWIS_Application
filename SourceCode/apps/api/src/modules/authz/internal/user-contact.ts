import { NotFoundError, PhoneExtensionSchema, PhoneSchema } from '@ccwis/contracts';
import { appUser } from '@ccwis/db';
import { Body, Controller, Headers, Injectable, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { assertVersion, parseBody, parseIfMatch } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { CurrentActor } from '../../platform/platform.api.js';
import { PERMISSIONS, RequirePermission } from '../authz.api.js';

/** Increment 222: the phone body; an empty phone clears it (an extension then needs a phone). */
export const StaffPhoneBody = z
  .object({
    phone: z.union([PhoneSchema, z.literal('').transform(() => null), z.null()]),
    phoneExtension: z
      .union([PhoneExtensionSchema, z.literal('').transform(() => null), z.null()])
      .optional()
      .transform((v) => v ?? null),
  })
  .strict()
  .refine((b) => b.phone !== null || b.phoneExtension === null, {
    path: ['phoneExtension'],
    message: 'An extension needs a phone number.',
  });
export type StaffPhone = { phone: string | null; phoneExtension: string | null };

/**
 * Increment 222 (product owner Q12, 2026-11-04): the administrator records a user's optional work
 * phone and extension; the user directory then pre-fills `worker.phone` and `supervisor.phone` on
 * assessments (increment 204). Identity (name, e-mail) stays with the identity provider.
 */
@Injectable()
export class UserContactService {
  async setPhone(tx: Tx, userId: string, next: StaffPhone, expected?: number) {
    const [user] = await tx.db
      .select({ phone: appUser.phone, phoneExtension: appUser.phoneExtension, version: appUser.version })
      .from(appUser)
      .where(and(eq(appUser.id, userId), isNull(appUser.deletedAt)));
    if (!user) throw new NotFoundError('The user was not found.');
    assertVersion(user.version, expected, 'user');
    if (user.phone === next.phone && user.phoneExtension === next.phoneExtension)
      return { id: userId, ...next, version: user.version };
    const [saved] = await tx.db
      .update(appUser)
      .set({ ...next, updatedBy: tx.actor.userId, updatedAt: tx.now, version: user.version + 1 })
      .where(and(eq(appUser.id, userId), eq(appUser.version, user.version)))
      .returning({ version: appUser.version });
    if (!saved) assertVersion(user.version + 1, user.version, 'user'); // changed between read and write
    await tx.audit({
      action: 'authz.user-phone-set',
      entityType: 'authz.user',
      entityId: userId,
      before: { phone: user.phone, phoneExtension: user.phoneExtension },
      after: next,
    });
    return { id: userId, ...next, version: saved?.version ?? user.version + 1 };
  }
}

@Controller('users')
export class UserContactController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly contacts: UserContactService,
  ) {}

  /** Increment 222: sets or clears a user's work phone (the same permission as the home unit). */
  @Put(':id/phone')
  @RequirePermission(PERMISSIONS.platformOrgUnitManage, 'use')
  setPhone(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    const next = parseBody(StaffPhoneBody, body);
    const expected = parseIfMatch(ifMatch);
    return this.uow.run(actor, (tx) => this.contacts.setPhone(tx, id, next, expected));
  }
}
