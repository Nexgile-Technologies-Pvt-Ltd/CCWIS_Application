import { DomainError, InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { adapterConfig, exchangeMessage, inboundMessage } from '@ccwis/db';
import {
  adapterById,
  type AdapterDefinition,
  idempotencyKey,
  validateInbound,
} from '@ccwis/engine-interfaces';
import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { EXCHANGE_MESSAGE_RECORD } from '../interfaces.api.js';
import { messageView } from './exchange-log.service.js';
import { InboundHandlers } from './outbound-files.js';

type Issue = { field: string; message: string };

/** SHA-256 of the body with its keys sorted, so the same message hashes the same. */
const hashOf = (body: unknown): string => {
  const canonical = JSON.stringify(body, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)),
        )
      : v,
  );
  return createHash('sha256')
    .update(canonical ?? '', 'utf8')
    .digest('hex');
};

/**
 * Inbound intake (increment 166; 45 CFR 1355.52(e)): a partner's service identity posts a message
 * for an enabled inbound adapter. It is validated against the adapter's contract, staged, and
 * handed to the owning module through the handler it registered (its `<module>.api.ts`), all in one
 * transaction. A refused message is still logged (rejected, with the issues and none of the body)
 * and the caller gets the refusal (never a success, PR4). The partner's reference is the
 * idempotency key: the same message again returns the first outcome.
 */
@Injectable()
export class InboundIntakeService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly handlers: InboundHandlers,
  ) {}

  async submit(actor: ActorContext, adapterId: string, reference: string, body: unknown) {
    const adapter = adapterById(adapterId);
    if (!adapter?.inbound || adapter.direction === 'outbound')
      throw new NotFoundError('There is no such inbound interface.');
    const key = idempotencyKey(adapterId, reference);
    const sha256 = hashOf(body);
    const earlier = await this.uow.run(actor, (tx) => this.precheck(tx, adapterId, key, sha256));
    if (earlier) return earlier;
    const checked = validateInbound(adapter.inbound, body);
    if (!checked.ok) {
      await this.uow.run(actor, (tx) =>
        this.record(tx, adapter, key, sha256, { issues: [...checked.issues] }),
      );
      throw new ValidationError(
        'The message does not match the interface contract.',
        this.details(checked.issues),
      );
    }
    try {
      return await this.uow.run(actor, (tx) => this.handOff(tx, adapter, key, sha256, checked.value));
    } catch (err) {
      if (!(err instanceof DomainError)) throw err;
      const issues = [{ field: 'message', message: err.message }];
      await this.uow.run(actor, (tx) => this.record(tx, adapter, key, sha256, { issues }));
      throw err;
    }
  }

  /** Refuses a disabled interface; returns the first outcome of a message received before. */
  private async precheck(tx: Tx, adapterId: string, key: string, sha256: string) {
    const [config] = await tx.db.select().from(adapterConfig).where(eq(adapterConfig.adapterId, adapterId));
    if (!config?.enabled) throw new InvalidTransitionError('This interface is not enabled for the agency.');
    const [seen] = await tx.db.select().from(exchangeMessage).where(eq(exchangeMessage.idempotencyKey, key));
    if (!seen) return null;
    if (seen.adapterId !== adapterId || seen.payloadSha256 !== sha256)
      throw new InvalidTransitionError('A different message with this reference was already received.');
    if (seen.status === 'rejected')
      throw new ValidationError(
        'This message was refused before; send a corrected one with a new reference.',
        [{ field: 'message', code: 'REJECTED', message: seen.deadLetterReason ?? 'Refused' }],
      );
    return messageView(seen);
  }

  private async handOff(
    tx: Tx,
    adapter: AdapterDefinition,
    key: string,
    sha256: string,
    value: Readonly<Record<string, string>>,
  ) {
    const contract = adapter.inbound!;
    const handler = this.handlers.get(contract.messageType);
    if (!handler || handler.owner !== contract.owner)
      throw new InvalidTransitionError(`No module receives ${contract.messageType} messages.`);
    const { reference } = await handler.handOff(tx, value);
    return messageView(await this.record(tx, adapter, key, sha256, { value, ownerReference: reference }));
  }

  /** Writes the log row and the staging row: handed off with the body, or rejected with the issues. */
  private async record(
    tx: Tx,
    adapter: AdapterDefinition,
    key: string,
    sha256: string,
    outcome: { issues?: Issue[]; value?: Readonly<Record<string, string>>; ownerReference?: string },
  ) {
    const status = outcome.issues ? 'rejected' : 'handed-off';
    const who = { createdBy: tx.actor.userId, updatedBy: tx.actor.userId, agencyId: tx.actor.agencyId };
    const [message] = await tx.db
      .insert(exchangeMessage)
      .values({
        ...who,
        adapterId: adapter.id,
        direction: 'inbound',
        idempotencyKey: key,
        status,
        payloadSha256: sha256,
        mappingVersion: adapter.mappings[0]?.version ?? 1,
        transport: 'api',
        destinationRef: outcome.ownerReference ?? null,
        deliveredAt: outcome.issues ? null : tx.now,
        deadLetterReason: outcome.issues
          ? outcome.issues
              .map((i) => `${i.field}: ${i.message}`)
              .join('; ')
              .slice(0, 500)
          : null,
      })
      .returning();
    if (!message) throw new Error('Insert returned nothing');
    await tx.db.insert(inboundMessage).values({
      ...who,
      messageId: message.id,
      adapterId: adapter.id,
      messageType: adapter.inbound!.messageType,
      ownerModule: adapter.inbound!.owner,
      status,
      body: outcome.value ? { ...outcome.value } : null,
      issues: outcome.issues ?? [],
      handedOffAt: outcome.issues ? null : tx.now,
      ownerReference: outcome.ownerReference ?? null,
    });
    await tx.audit({
      action: outcome.issues ? 'interfaces.inbound-rejected' : 'interfaces.inbound-handed-off',
      entityType: EXCHANGE_MESSAGE_RECORD,
      entityId: message.id,
      after: { adapterId: adapter.id, status, issues: outcome.issues?.length ?? 0 },
    });
    return message;
  }

  private details(issues: readonly Issue[]) {
    return issues.map((i) => ({ field: i.field, code: 'INVALID', message: i.message }));
  }
}
