import { ConcurrencyConflictError, InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { exchangeAttempt, exchangeMessage } from '@ccwis/db';
import { canReplay } from '@ccwis/engine-interfaces';
import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, lt, type SQL } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { EXCHANGE_MESSAGE_RECORD } from '../interfaces.api.js';

type MessageRow = typeof exchangeMessage.$inferSelect;

export interface LogFilters {
  readonly adapterId?: string | undefined;
  readonly status?: string | undefined;
  readonly direction?: 'outbound' | 'inbound' | undefined;
  /** Created on or after this date (yyyy-mm-dd, UTC). */
  readonly from?: string | undefined;
  /** Created before the day after this date. */
  readonly to?: string | undefined;
  readonly limit: number;
}

const iso = (d: Date | null) => d?.toISOString() ?? null;

/** A log row: the facts of the exchange, the payload's hash and size, never the payload. */
export const messageView = (m: MessageRow) => ({
  id: m.id,
  version: m.version,
  adapterId: m.adapterId,
  direction: m.direction,
  status: m.status,
  eventName: m.eventName,
  aggregateId: m.aggregateId,
  attempts: m.attempts,
  nextAttemptAt: iso(m.nextAttemptAt),
  lastError: m.lastError,
  deadLetterReason: m.deadLetterReason,
  deadLetteredAt: iso(m.deadLetteredAt),
  payloadSha256: m.payloadSha256,
  payloadBytes: m.payloadBytes,
  mappingVersion: m.mappingVersion,
  transport: m.transport,
  destinationRef: m.destinationRef,
  deliveredAt: iso(m.deliveredAt),
  replayCount: m.replayCount,
  lastReplayedAt: iso(m.lastReplayedAt),
  createdAt: m.createdAt.toISOString(),
  canReplay: canReplay(m.status),
});

/** The exchange log (increment 166): list with filters, one message with its attempts, replay. */
@Injectable()
export class ExchangeLogService {
  constructor(private readonly uow: UnitOfWork) {}

  list(actor: ActorContext, f: LogFilters) {
    return this.uow.run(actor, async (tx) => {
      const where: SQL[] = [];
      if (f.adapterId) where.push(eq(exchangeMessage.adapterId, f.adapterId));
      if (f.status) where.push(eq(exchangeMessage.status, f.status));
      if (f.direction) where.push(eq(exchangeMessage.direction, f.direction));
      if (f.from) where.push(gte(exchangeMessage.createdAt, new Date(`${f.from}T00:00:00Z`)));
      if (f.to)
        where.push(lt(exchangeMessage.createdAt, new Date(Date.parse(`${f.to}T00:00:00Z`) + 86_400_000)));
      const rows = await tx.db
        .select()
        .from(exchangeMessage)
        .where(where.length ? and(...where) : undefined)
        .orderBy(desc(exchangeMessage.createdAt))
        .limit(f.limit);
      return rows.map(messageView);
    });
  }

  detail(actor: ActorContext, id: string) {
    return this.uow.run(actor, async (tx) => {
      const [m] = await tx.db.select().from(exchangeMessage).where(eq(exchangeMessage.id, id));
      if (!m) throw new NotFoundError('Message not found');
      const attempts = await tx.db
        .select()
        .from(exchangeAttempt)
        .where(eq(exchangeAttempt.messageId, id))
        .orderBy(asc(exchangeAttempt.attemptNo));
      return {
        ...messageView(m),
        attemptLog: attempts.map((a) => ({
          attemptNo: a.attemptNo,
          startedAt: a.startedAt.toISOString(),
          finishedAt: a.finishedAt.toISOString(),
          outcome: a.outcome,
          error: a.error,
          receiptRef: a.receiptRef,
        })),
      };
    });
  }

  /**
   * An administrator replays a dead-lettered message (If-Match: its version) with a reason: it is
   * queued again with a fresh retry cycle; the worker sends it under the same idempotency key.
   */
  replay(actor: ActorContext, id: string, expected: number, reason: string) {
    return this.uow.run(actor, async (tx) => {
      const [m] = await tx.db.select().from(exchangeMessage).where(eq(exchangeMessage.id, id));
      if (!m) throw new NotFoundError('Message not found');
      assertVersion(m.version, expected, 'message');
      if (!canReplay(m.status))
        throw new InvalidTransitionError('Only a dead-lettered message can be replayed.');
      const [row] = await tx.db
        .update(exchangeMessage)
        .set({
          status: 'pending',
          nextAttemptAt: tx.now,
          replayBase: m.attempts,
          replayCount: m.replayCount + 1,
          lastReplayedBy: actor.userId,
          lastReplayedAt: tx.now,
          deadLetteredAt: null,
          version: m.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(exchangeMessage.id, id), eq(exchangeMessage.version, m.version)))
        .returning();
      if (!row) throw new ConcurrencyConflictError('Someone else changed this message. Reload it.');
      await tx.audit({
        action: 'interfaces.message-replayed',
        entityType: EXCHANGE_MESSAGE_RECORD,
        entityId: id,
        before: { status: m.status, deadLetterReason: m.deadLetterReason, attempts: m.attempts },
        after: { status: row.status, replayCount: row.replayCount, reason },
      });
      return messageView(row);
    });
  }
}
