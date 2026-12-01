import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { standardColumns } from './columns.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `interfaces` (increment 166; engineering-standard §6.7; 45 CFR 1355.52(e), 1355.53(a)):
 * per-agency adapter configuration, the files a module froze for delivery, the exchange log
 * (message, attempts, status, payload hash; never the payload of an outbound message) and the
 * staging of inbound messages. Secrets are referenced by name in `settings`, never stored.
 */
export const interfacesSchema = pgSchema('interfaces');

/** An agency's configuration of one catalogue adapter (metadata; administered and audited). */
export const adapterConfig = interfacesSchema
  .table(
    'adapter_config',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      adapterId: text('adapter_id').notNull(),
      enabled: boolean('enabled').notNull().default(false),
      /** Events since this instant are routed (set when the configuration is enabled). */
      enabledAt: timestamp('enabled_at', { withTimezone: true }),
      /** event | schedule */
      trigger: text('trigger').notNull().default('event'),
      /** For trigger schedule: messages wait for the next window of this many minutes. */
      everyMinutes: integer('every_minutes'),
      mappingVersion: integer('mapping_version').notNull(),
      transport: text('transport').notNull(),
      /** A named endpoint resolved by the deployment (a folder, a URL), never a URL here. */
      endpointName: text('endpoint_name').notNull(),
      /** Non-secret settings and secret references (`env:NAME`, `sm:path`) per the adapter's schema. */
      settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default({}),
    },
    (t) => [
      uniqueIndex('adapter_config_agency_adapter_uq').on(t.agencyId, t.adapterId),
      tenantIsolation('adapter_config'),
    ],
  )
  .enableRLS();

/** Where the router left off for an agency's adapter (bounds the outbox scan). */
export const adapterCursor = interfacesSchema
  .table(
    'adapter_cursor',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      adapterId: text('adapter_id').notNull(),
      lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      uniqueIndex('adapter_cursor_agency_adapter_uq').on(t.agencyId, t.adapterId),
      tenantIsolation('adapter_cursor'),
    ],
  )
  .enableRLS();

/**
 * A file a module froze for delivery (the approved AFCARS file): the adapter delivers exactly
 * this, so what was approved is what was sent. Business data, protected by RLS like its source.
 */
export const outboundFile = interfacesSchema
  .table(
    'outbound_file',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      /** afcars-ooh */
      kind: text('kind').notNull(),
      sourceType: text('source_type').notNull(),
      sourceId: uuid('source_id').notNull(),
      fileName: text('file_name').notNull(),
      contentType: text('content_type').notNull(),
      content: text('content').notNull(),
      sha256: text('sha256').notNull(),
      byteLength: integer('byte_length').notNull(),
    },
    (t) => [
      uniqueIndex('outbound_file_source_uq').on(t.agencyId, t.kind, t.sourceId),
      tenantIsolation('outbound_file'),
    ],
  )
  .enableRLS();

/** One message of the exchange log, outbound or inbound. No payload: its hash and size only. */
export const exchangeMessage = interfacesSchema
  .table(
    'exchange_message',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      adapterId: text('adapter_id').notNull(),
      /** outbound | inbound */
      direction: text('direction').notNull(),
      /** Outbound `<adapter>:<event id>`; inbound `<adapter>:<partner reference>`. */
      idempotencyKey: text('idempotency_key').notNull(),
      sourceEventId: uuid('source_event_id'),
      eventName: text('event_name'),
      aggregateId: uuid('aggregate_id'),
      /** pending | sending | retrying | delivered | dead-lettered | rejected | handed-off */
      status: text('status').notNull(),
      attempts: integer('attempts').notNull().default(0),
      /** Attempts before the last replay (the retry policy counts the attempts after it). */
      replayBase: integer('replay_base').notNull().default(0),
      nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }),
      lastError: text('last_error'),
      deadLetterReason: text('dead_letter_reason'),
      deadLetteredAt: timestamp('dead_lettered_at', { withTimezone: true }),
      payloadSha256: text('payload_sha256'),
      payloadBytes: integer('payload_bytes'),
      mappingVersion: integer('mapping_version').notNull(),
      transport: text('transport').notNull(),
      /** The delivered file name or the partner's reference. */
      destinationRef: text('destination_ref'),
      deliveredAt: timestamp('delivered_at', { withTimezone: true }),
      replayCount: integer('replay_count').notNull().default(0),
      lastReplayedBy: uuid('last_replayed_by'),
      lastReplayedAt: timestamp('last_replayed_at', { withTimezone: true }),
    },
    (t) => [
      uniqueIndex('exchange_message_idempotency_uq').on(t.agencyId, t.adapterId, t.idempotencyKey),
      index('exchange_message_due_idx')
        .on(t.agencyId, t.nextAttemptAt)
        .where(sql`status in ('pending', 'sending', 'retrying')`),
      index('exchange_message_log_idx').on(t.agencyId, t.adapterId, t.createdAt),
      tenantIsolation('exchange_message'),
    ],
  )
  .enableRLS();

/** One delivery attempt of a message: when, the outcome and the error text (never the payload). */
export const exchangeAttempt = interfacesSchema
  .table(
    'exchange_attempt',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      messageId: uuid('message_id')
        .notNull()
        .references(() => exchangeMessage.id),
      attemptNo: integer('attempt_no').notNull(),
      startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
      finishedAt: timestamp('finished_at', { withTimezone: true }).notNull(),
      /** delivered | failed */
      outcome: text('outcome').notNull(),
      error: text('error'),
      receiptRef: text('receipt_ref'),
    },
    (t) => [
      uniqueIndex('exchange_attempt_message_no_uq').on(t.messageId, t.attemptNo),
      tenantIsolation('exchange_attempt'),
    ],
  )
  .enableRLS();

/**
 * Staging of an inbound message: the validated body (declared fields only) or, for a refused
 * message, the issues and nothing of the body. Handed to the owning module through its contract.
 */
export const inboundMessage = interfacesSchema
  .table(
    'inbound_message',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      messageId: uuid('message_id')
        .notNull()
        .references(() => exchangeMessage.id),
      adapterId: text('adapter_id').notNull(),
      messageType: text('message_type').notNull(),
      ownerModule: text('owner_module').notNull(),
      /** staged | rejected | handed-off */
      status: text('status').notNull(),
      body: jsonb('body').$type<Record<string, string>>(),
      issues: jsonb('issues').$type<{ field: string; message: string }[]>().notNull().default([]),
      handedOffAt: timestamp('handed_off_at', { withTimezone: true }),
      ownerReference: text('owner_reference'),
    },
    (t) => [uniqueIndex('inbound_message_message_uq').on(t.messageId), tenantIsolation('inbound_message')],
  )
  .enableRLS();
