import { DomainError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { device } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, lt } from 'drizzle-orm';
import { z } from 'zod';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { DEVICE_RECORD } from '../mobile.api.js';

export type DeviceStatus = 'active' | 'revoked' | 'wipe';

/** A revoked or wiped device is refused on every data call (MOB-SEC-03; technical documentation §12.1). */
export class DeviceBlockedError extends DomainError {
  readonly category = 'forbidden' as const;
  constructor(readonly code: 'DEVICE_REVOKED' | 'DEVICE_WIPE') {
    super(
      code === 'DEVICE_WIPE'
        ? 'This device has been wiped by your agency.'
        : 'This device has been revoked by your agency. Contact your administrator.',
    );
  }
}

/** POST /mobile/devices (API contract §10). */
export const DeviceRegistration = z.object({
  deviceId: z.string().uuid(),
  platform: z.enum(['ios', 'android']),
  osVersion: z.string().trim().min(1).max(50),
  appVersion: z.string().trim().min(1).max(50),
  model: z.string().trim().max(100).nullable().optional(),
  mdmId: z.string().trim().max(200).nullable().optional(),
  pushToken: z.string().trim().max(4096).nullable().optional(),
  posture: z
    .object({
      passcodeSet: z.boolean(),
      rooted: z.boolean().nullable(),
      attestation: z.string().max(100).nullable(),
    })
    .nullable()
    .optional(),
  /** Items waiting on the device (device administration, C12); optional. */
  pendingCount: z.number().int().min(0).nullable().optional(),
});
export type DeviceRegistrationInput = z.infer<typeof DeviceRegistration>;

/** How often a device's last contact is written (not on every request: each write is audited). */
const LAST_CONTACT_EVERY_MS = 5 * 60 * 1000;

const view = (r: typeof device.$inferSelect) => ({
  deviceId: r.id,
  userId: r.userId,
  platform: r.platform,
  osVersion: r.osVersion,
  appVersion: r.appVersion,
  model: r.model,
  mdmId: r.mdmId,
  hasPushToken: r.pushToken !== null,
  posture: r.posture,
  status: r.status as DeviceStatus,
  pendingCount: r.pendingCount,
  registeredAt: r.registeredAt.toISOString(),
  lastContactAt: r.lastContactAt.toISOString(),
  version: r.version,
});

/**
 * The device registry (technical documentation C3, §12.1; MOB-SEC-03). A device is registered by
 * the worker using it; an administrator with `mobile.device.manage` revokes it (it locks and stops
 * syncing) or wipes it (it erases its store at once). The status reaches the app at bootstrap, and
 * every other mobile call from a revoked or wiped device is refused.
 */
@Injectable()
export class DeviceRegistry {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  register(actor: ActorContext, input: DeviceRegistrationInput) {
    return this.uow.run(actor, async (tx) => {
      const [prev] = await tx.db.select().from(device).where(eq(device.id, input.deviceId));
      const values = {
        userId: actor.userId,
        platform: input.platform,
        osVersion: input.osVersion,
        appVersion: input.appVersion,
        model: input.model ?? null,
        mdmId: input.mdmId ?? null,
        pushToken: input.pushToken ?? null,
        posture: input.posture ?? null,
        pendingCount: input.pendingCount ?? null,
        lastContactAt: tx.now,
        updatedBy: actor.userId,
        updatedAt: tx.now,
      };
      if (prev) {
        await tx.db
          .update(device)
          .set({ ...values, version: prev.version + 1 })
          .where(eq(device.id, prev.id));
      } else {
        await tx.db.insert(device).values({
          ...values,
          id: input.deviceId,
          agencyId: actor.agencyId,
          status: 'active',
          registeredAt: tx.now,
          createdBy: actor.userId,
        });
      }
      await tx.audit({
        action: prev ? 'mobile.device-updated' : 'mobile.device-registered',
        entityType: DEVICE_RECORD,
        entityId: input.deviceId,
        after: {
          platform: input.platform,
          osVersion: input.osVersion,
          appVersion: input.appVersion,
          model: input.model ?? null,
        },
      });
      return { deviceId: input.deviceId, status: (prev?.status ?? 'active') as DeviceStatus };
    });
  }

  /** The device's status; an id never registered counts as active (the app registers it later). */
  async status(tx: Tx, deviceId: string): Promise<DeviceStatus> {
    const [row] = await tx.db.select({ status: device.status }).from(device).where(eq(device.id, deviceId));
    return (row?.status ?? 'active') as DeviceStatus;
  }

  /**
   * Refuses a revoked or wiped device and records the device's last contact (at most every few
   * minutes). Bootstrap, ping and registration answer a blocked device, so it learns its status.
   */
  check(actor: ActorContext, deviceId: string) {
    return this.uow.run(actor, async (tx) => {
      const status = await this.status(tx, deviceId);
      await tx.db
        .update(device)
        .set({ lastContactAt: tx.now })
        .where(
          and(
            eq(device.id, deviceId),
            lt(device.lastContactAt, new Date(tx.now.getTime() - LAST_CONTACT_EVERY_MS)),
          ),
        );
      if (status === 'revoked') throw new DeviceBlockedError('DEVICE_REVOKED');
      if (status === 'wipe') throw new DeviceBlockedError('DEVICE_WIPE');
    });
  }

  list(actor: ActorContext) {
    return this.uow.run(actor, async (tx) => {
      const rows = await tx.db.select().from(device).orderBy(desc(device.lastContactAt)).limit(500);
      // C12: the web screen names each device's worker.
      const names = await this.users.names(
        tx,
        rows.map((r) => r.userId),
      );
      return { devices: rows.map((r) => ({ ...view(r), workerName: names[r.userId] ?? null })) };
    });
  }

  /** Revoke or wipe (C12): the administrator's If-Match version is checked. */
  setStatus(actor: ActorContext, deviceId: string, status: 'revoked' | 'wipe', expected?: number) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(device).where(eq(device.id, deviceId));
      if (!row) throw new NotFoundError('Device not found.');
      assertVersion(row.version, expected, 'device');
      if (row.status === 'wipe' && status === 'revoked')
        throw new ValidationError('This device has already been wiped.', []);
      const [updated] = await tx.db
        .update(device)
        .set({
          status,
          statusChangedAt: tx.now,
          statusChangedBy: actor.userId,
          version: row.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(device.id, deviceId), eq(device.version, row.version)))
        .returning();
      await tx.audit({
        action: status === 'wipe' ? 'mobile.device-wiped' : 'mobile.device-revoked',
        entityType: DEVICE_RECORD,
        entityId: deviceId,
        before: { status: row.status },
        after: { status },
      });
      return view(updated ?? { ...row, status });
    });
  }
}
