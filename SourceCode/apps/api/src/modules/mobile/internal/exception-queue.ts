import { syncException } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../../../infrastructure/app-config.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { NOTIFIER, type Notifier } from '../../notify/notify.api.js';
import { MOBILE_PERMISSIONS } from '../mobile.api.js';
import type { Envelope } from './command-envelope.js';
import { type ConflictRule, MobileConfig } from './mobile-config.js';

/** How the conflict alert names the record (the record type is the command's prefix, as on the device). */
const RECORD_WORDS: Readonly<Record<string, string>> = { contact: 'contact note', assessment: 'assessment' };

/**
 * C17: whether the agency's conflict rules ask an administrator to review a conflict on this record
 * type, matched as the device matches them (MobileApp/src/core/sync/conflicts.ts ruleFor): a field's
 * own rule first, then the record type's `*` rule. Only the device holds the copy it changed, so
 * CCWIS cannot tell which fields changed on both sides; it alerts when any field's rule is alert-admin.
 */
export function alertsAdmin(rules: readonly ConflictRule[], recordType: string): boolean {
  const mine = rules.filter((r) => r.recordType === recordType);
  const fields = new Set(mine.map((r) => r.field));
  return [...fields].some((f) => mine.find((r) => r.field === f)?.action === 'alert-admin');
}

/**
 * The sync exception queue (technical documentation §7; mobile.sync_exception): a command refused
 * because the worker lost access to its case while offline stays on the device, and a copy,
 * encrypted with MOBILE_EXCEPTION_KEY, waits here for the supervisor. Never lost, never applied.
 * C17: a command that conflicted with a newer copy in CCWIS waits here too when the agency's
 * conflict rules say an administrator reviews it, and the administrators (`mobile.device.manage`)
 * are told through a notification. The worker still settles the conflict on the device.
 */
@Injectable()
export class ExceptionQueue {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(APP_CONFIG) private readonly appConfig: AppConfig,
    private readonly config: MobileConfig,
    @Inject(NOTIFIER) private readonly notifier: Notifier,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  /** Technical documentation §7: refused for lost access, the item waits for the supervisor too. */
  queue(actor: ActorContext, deviceId: string, env: Envelope, reason: string) {
    return this.uow.run(actor, (tx) => this.insert(tx, deviceId, env, 'access-lost', reason));
  }

  /** C17: a conflict on a record type whose rules say alert-admin waits here, and the administrators are told. */
  conflicted(actor: ActorContext, deviceId: string, env: Envelope) {
    const recordType = env.type.split('.')[0]!;
    return this.uow.run(actor, async (tx) => {
      if (!alertsAdmin(await this.config.conflictRules(tx), recordType)) return;
      const id = await this.insert(tx, deviceId, env, 'conflict', 'conflict');
      if (!id) return;
      const worker = (await this.users.names(tx, [actor.userId]))[actor.userId] ?? 'A worker';
      // Each administrator by name, with no record: the alert names no case, so an administrator who
      // cannot read the case learns nothing of it (a capability audience needs a record to check).
      for (const admin of await this.users.withCapability(tx, MOBILE_PERMISSIONS.manageDevices))
        await this.notifier.notify(tx, {
          trigger: 'mobile.sync-conflict',
          dedupeKey: `sync-conflict:${id}`,
          type: 'sync-conflict',
          template: 'sync-conflict',
          priority: 'normal',
          audience: 'payload:adminId',
          record: null,
          payload: { adminId: admin.id },
          values: { title: RECORD_WORDS[recordType] ?? recordType, worker },
          ruleRef: 'mobile.conflict-rules#alert-admin',
        });
    });
  }

  private async insert(
    tx: Tx,
    deviceId: string,
    env: Envelope,
    reason: 'access-lost' | 'conflict',
    refusal: string,
  ): Promise<string | null> {
    const [row] = await tx.db
      .insert(syncException)
      .values({
        agencyId: tx.actor.agencyId,
        userId: tx.actor.userId,
        deviceId,
        commandId: env.commandId,
        commandType: env.type,
        caseKind: env.caseRef?.kind ?? null,
        caseId: env.caseRef?.id ?? null,
        reason,
        itemEncrypted: this.encrypt(JSON.stringify(env)),
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .onConflictDoNothing()
      .returning({ id: syncException.id });
    if (!row) return null;
    await tx.audit({
      action: 'mobile.exception-queued',
      entityType: 'mobile.sync-exception',
      entityId: row.id,
      after: {
        commandType: env.type,
        caseKind: env.caseRef?.kind ?? null,
        caseId: env.caseRef?.id ?? null,
        refusal,
      },
    });
    return row.id;
  }

  /** C12: the queued command as the device sent it; null without the key or the copy. */
  read(itemEncrypted: string | null): Envelope | null {
    const key = this.key();
    const [iv, tag, data] = (itemEncrypted ?? '').split(':').map((p) => Buffer.from(p, 'base64'));
    if (!key || !iv || !tag || !data) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')) as Envelope;
  }

  private key(): Buffer | null {
    const secret = this.appConfig.MOBILE_EXCEPTION_KEY;
    return secret ? createHash('sha256').update(secret).digest() : null;
  }

  /** AES-256-GCM with MOBILE_EXCEPTION_KEY (as vendor tax ids); null when the key is not configured. */
  private encrypt(plain: string): string | null {
    const key = this.key();
    if (!key) return null;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join(':');
  }
}
