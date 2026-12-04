import type { ActorAccess } from '../common/access-scope.js';
import { type Clock, type EventName, isEventName } from '@ccwis/contracts';
import * as schema from '@ccwis/db';
import { auditEvent, outboxEvent, uuidv7 } from '@ccwis/db';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type pg from 'pg';
import { RECORD_CHANGED, RecordChangeFeed } from './record-changes.js';

export type Db = NodePgDatabase<typeof schema>;

/** Who is acting, for which tenant, under which correlation id. Resolved from the session only (PR1). */
export interface ActorContext {
  readonly agencyId: string;
  readonly userId: string;
  readonly correlationId: string;
  /** Increment 134 (F2): the user's data scopes, home unit and the unit tree; absent for the system. */
  readonly access?: ActorAccess | undefined;
  /** Mobile sync: the device command this operation runs for; absent for every other caller. */
  readonly device?: DeviceCommand | undefined;
}

/**
 * A command from the CCWIS Field mobile app (technical documentation §6.4). Each audit entry of the
 * operation carries the device, the command and the capture time (MOB-SEC-08), and `inTransaction`
 * writes the ledger row in the same transaction as the change, once, before it commits.
 */
export interface DeviceCommand {
  readonly deviceId: string;
  /** Null for device reads (the briefcase download), which are not commands. */
  readonly commandId: string | null;
  /** When the worker captured the item, as the device's clock read it. */
  readonly capturedAt: Date | null;
  readonly inTransaction?: (tx: Tx) => Promise<void>;
}

export interface AuditEntry {
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly before?: unknown;
  readonly after?: unknown;
  readonly configVersion?: string;
}

export interface DomainEvent {
  readonly name: EventName;
  readonly aggregateId: string;
  readonly payload: Record<string, unknown>;
}

/** A transaction with the tenant set, plus audit and outbox writers bound to it. */
export interface Tx {
  readonly db: Db;
  readonly actor: ActorContext;
  readonly now: Date;
  audit(entry: AuditEntry): Promise<void>;
  publish(event: DomainEvent): Promise<void>;
}

/** The outbox row of a published event (its id is the event id consumers dedupe on). */
export interface PublishedEvent extends DomainEvent {
  readonly id: string;
}

/**
 * Increment 162: a reaction to a domain event inside the publishing transaction (the notify module
 * turns events into notifications, so a failed notification rolls the change back, BR-SPLAN-010).
 * A subscriber must not publish events itself.
 */
export type EventSubscriber = (tx: Tx, event: PublishedEvent) => Promise<void>;

/**
 * One business operation = one transaction (PR8; engineering-standard §6.1, §6.5): the record
 * change, its audit event and its outbox event commit together or not at all. Each transaction
 * drops to `ccwis_app` and sets `app.tenant_id`, so RLS applies whatever the login role is.
 */
export class UnitOfWork {
  private readonly subscribers: EventSubscriber[] = [];
  /** Device commands whose ledger row has committed (one per command, whatever the service does). */
  private readonly ledgered = new WeakSet<DeviceCommand>();

  constructor(
    private readonly pool: pg.Pool,
    private readonly clock: Clock,
    /** Increment 164: audited changes of watched records become outbox events (record-changes.ts). */
    private readonly changes: RecordChangeFeed = new RecordChangeFeed(),
  ) {}

  /** Increment 162: modules subscribe at start-up (onModuleInit). */
  subscribe(subscriber: EventSubscriber): void {
    this.subscribers.push(subscriber);
  }

  async run<T>(actor: ActorContext, work: (tx: Tx) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE ccwis_app');
      await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [actor.agencyId]);
      // Increment 136 (F3): who and which request, for the row-change capture trigger.
      await client.query(
        `SELECT set_config('app.user_id', $1, true), set_config('app.correlation_id', $2, true)`,
        [actor.userId, actor.correlationId],
      );
      // Keyed by type and id: one record audited under two types publishes both.
      const changed = new Map<string, { entityId: string; recordType: string }>();
      const tx = this.bind(drizzle(client, { schema }), actor, changed);
      const result = await work(tx);
      for (const { entityId, recordType } of changed.values())
        await tx.publish({ name: RECORD_CHANGED, aggregateId: entityId, payload: { recordType } });
      // Mobile sync: the ledger row commits with the change or not at all (technical documentation §6.4).
      const device = actor.device;
      const ledger = device?.inTransaction && !this.ledgered.has(device) ? device : undefined;
      if (ledger) await ledger.inTransaction!(tx);
      await client.query('COMMIT');
      if (ledger) this.ledgered.add(ledger);
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  private bind(
    db: Db,
    actor: ActorContext,
    changed: Map<string, { entityId: string; recordType: string }>,
  ): Tx {
    const now = this.clock.now();
    const subscribers = this.subscribers;
    const tx: Tx = {
      db,
      actor,
      now,
      audit: async (entry) => {
        if (this.changes.isChange(entry))
          changed.set(`${entry.entityType}:${entry.entityId}`, {
            entityId: entry.entityId,
            recordType: entry.entityType,
          });
        await db.insert(auditEvent).values({
          agencyId: actor.agencyId,
          actorId: actor.userId,
          correlationId: actor.correlationId,
          occurredAt: now,
          ...(actor.device
            ? {
                deviceId: actor.device.deviceId,
                commandId: actor.device.commandId,
                capturedAt: actor.device.capturedAt,
              }
            : {}),
          ...entry,
        });
      },
      publish: async (event) => {
        if (!isEventName(event.name)) throw new Error(`Invalid event name ${event.name}`);
        const id = uuidv7();
        await db.insert(outboxEvent).values({
          id,
          agencyId: actor.agencyId,
          correlationId: actor.correlationId,
          occurredAt: now,
          eventName: event.name,
          aggregateId: event.aggregateId,
          payload: event.payload,
        });
        for (const subscriber of subscribers) await subscriber(tx, { ...event, id });
      },
    };
    return tx;
  }
}
