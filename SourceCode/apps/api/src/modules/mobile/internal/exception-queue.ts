import { syncException } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../../../infrastructure/app-config.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import type { Envelope } from './command-envelope.js';

/**
 * The sync exception queue (technical documentation §7; mobile.sync_exception): a command refused
 * because the worker lost access to its case while offline stays on the device, and a copy,
 * encrypted with MOBILE_EXCEPTION_KEY, waits here for the supervisor. Never lost, never applied.
 */
@Injectable()
export class ExceptionQueue {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(APP_CONFIG) private readonly appConfig: AppConfig,
  ) {}

  /** Technical documentation §7: refused for lost access, the item waits for the supervisor too. */
  queue(actor: ActorContext, deviceId: string, env: Envelope, reason: string) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db
        .insert(syncException)
        .values({
          agencyId: actor.agencyId,
          userId: actor.userId,
          deviceId,
          commandId: env.commandId,
          commandType: env.type,
          caseKind: env.caseRef?.kind ?? null,
          caseId: env.caseRef?.id ?? null,
          reason: 'access-lost',
          itemEncrypted: this.encrypt(JSON.stringify(env)),
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .onConflictDoNothing()
        .returning({ id: syncException.id });
      if (row)
        await tx.audit({
          action: 'mobile.exception-queued',
          entityType: 'mobile.sync-exception',
          entityId: row.id,
          after: {
            commandType: env.type,
            caseKind: env.caseRef?.kind ?? null,
            caseId: env.caseRef?.id ?? null,
            refusal: reason,
          },
        });
    });
  }

  /** AES-256-GCM with MOBILE_EXCEPTION_KEY (as vendor tax ids); null when the key is not configured. */
  private encrypt(plain: string): string | null {
    const secret = this.appConfig.MOBILE_EXCEPTION_KEY;
    if (!secret) return null;
    const key = createHash('sha256').update(secret).digest();
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join(':');
  }
}
