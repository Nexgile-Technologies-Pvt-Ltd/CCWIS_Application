import { sql } from 'drizzle-orm';
import { bigserial, index, integer, jsonb, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from '../ids.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `audit`: append-only audit stream and transactional outbox (DM3; engineering-standard §6.5).
 * Both rows are written in the same transaction as the change they describe. The application role
 * may INSERT and SELECT audit rows only; they are never updated or deleted (grants migration).
 * The outbox publisher (worker) marks rows published, or records failed attempts and dead-letters
 * them (increment 129); those are the only UPDATEs allowed here.
 */
export const audit = pgSchema('audit');

/**
 * Increment 136 (F3): every insert, update and delete on a business table, written by the database
 * trigger `audit.capture_row_change` (migration 0143), never by the application: the changed columns
 * with their values before and after, the actor and the correlation id from the transaction settings.
 * Sensitive columns are masked. Rows are sealed into a hash chain per tenant by the audit job.
 */
export const rowChange = audit
  .table(
    'row_change',
    {
      id: uuid('id')
        .primaryKey()
        .$defaultFn(() => uuidv7()),
      seq: bigserial('seq', { mode: 'number' }).notNull(),
      agencyId: agencyIdColumn(),
      occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
      actorId: uuid('actor_id'),
      correlationId: text('correlation_id'),
      tableName: text('table_name').notNull(),
      rowId: uuid('row_id').notNull(),
      /** insert | update | delete */
      action: text('action').notNull(),
      before: jsonb('before'),
      after: jsonb('after'),
      prevHash: text('prev_hash'),
      hash: text('hash'),
    },
    (t) => [
      index('row_change_row_idx').on(t.tableName, t.rowId),
      // The audit job and the integrity check read one tenant's chain in sequence order: tenant
      // first, so another tenant's rows are never walked (the RLS filter alone does not use an index).
      index('row_change_unsealed_idx')
        .on(t.agencyId, t.seq)
        .where(sql`hash is null`),
      index('row_change_sealed_idx')
        .on(t.agencyId, t.seq)
        .where(sql`hash is not null`),
      tenantIsolation('row_change'),
    ],
  )
  .enableRLS();

export const auditEvent = audit
  .table(
    'audit_event',
    {
      id: uuid('id')
        .primaryKey()
        .$defaultFn(() => uuidv7()),
      seq: bigserial('seq', { mode: 'number' }).notNull(),
      agencyId: agencyIdColumn(),
      occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
      actorId: uuid('actor_id').notNull(),
      correlationId: text('correlation_id').notNull(),
      action: text('action').notNull(),
      entityType: text('entity_type').notNull(),
      entityId: uuid('entity_id').notNull(),
      before: jsonb('before'),
      after: jsonb('after'),
      configVersion: text('config_version'),
      /**
       * Mobile sync (technical documentation §6.4, Figure 13; MOB-SEC-08, C11): the device, the
       * command and when the worker captured the item on the device. Null on every other entry; the
       * hash chain leaves null values of these columns out, so rows sealed before they existed still
       * verify (audit-chain.ts).
       */
      deviceId: uuid('device_id'),
      commandId: uuid('command_id'),
      capturedAt: timestamp('captured_at', { withTimezone: true }),
      /** Increment 136: the hash chain per tenant (sealed by the audit job). */
      prevHash: text('prev_hash'),
      hash: text('hash'),
    },
    (t) => [
      index('audit_event_entity_idx').on(t.entityType, t.entityId),
      index('audit_event_unsealed_idx')
        .on(t.agencyId, t.seq)
        .where(sql`hash is null`),
      index('audit_event_sealed_idx')
        .on(t.agencyId, t.seq)
        .where(sql`hash is not null`),
      tenantIsolation('audit_event'),
    ],
  )
  .enableRLS();

export const outboxEvent = audit
  .table(
    'outbox_event',
    {
      id: uuid('id')
        .primaryKey()
        .$defaultFn(() => uuidv7()),
      seq: bigserial('seq', { mode: 'number' }).notNull(),
      agencyId: agencyIdColumn(),
      occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
      eventName: text('event_name').notNull(),
      aggregateId: uuid('aggregate_id').notNull(),
      correlationId: text('correlation_id').notNull(),
      /** Ids and facts about the aggregate only, never other modules' data (engineering-standard §1). */
      payload: jsonb('payload').notNull(),
      publishedAt: timestamp('published_at', { withTimezone: true }),
      /**
       * Increment 129: failed sends are retried with back-off; after the last attempt the event is
       * dead-lettered (kept, not sent) so it no longer blocks the events behind it.
       */
      attempts: integer('attempts').notNull().default(0),
      nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }),
      lastError: text('last_error'),
      deadLetteredAt: timestamp('dead_lettered_at', { withTimezone: true }),
    },
    (t) => [
      index('outbox_event_unpublished_idx')
        .on(t.seq)
        .where(sql`published_at is null`),
      // Increment 166: the adapter router reads an agency's events of a name since a point in time.
      index('outbox_event_agency_name_time_idx').on(t.agencyId, t.eventName, t.occurredAt),
      tenantIsolation('outbox_event'),
    ],
  )
  .enableRLS();
