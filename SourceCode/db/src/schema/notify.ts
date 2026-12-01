import { sql } from 'drizzle-orm';
import { index, integer, jsonb, pgSchema, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { standardColumns } from './columns.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `notify` (increment 162; phase 2 §4.6; BR-NOTIF-001…008). Subscriptions, templates and
 * escalation are decision tables (configuration); these tables hold what they produce: one inbox
 * row per recipient, the e-mail deliveries the worker sends, and each user's preferences.
 */
export const notifySchema = pgSchema('notify');

/**
 * A user's notification (the inbox row). Created with exactly one recipient (BR-NOTIF-002). The
 * dedupe key makes a notification once per recipient and event (BR-NOTIF-008), e.g.
 * `event:<outbox id>` or `timer:<id>:overdue:1`.
 */
export const notification = notifySchema
  .table(
    'notification',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      recipientUserId: uuid('recipient_user_id').notNull(),
      /** Code value from `notification-type`. */
      type: text('type').notNull(),
      /** system | external (CJAMS System Alerts and Alerts from External Entities tabs). */
      source: text('source').notNull().default('system'),
      /** low | normal | high | urgent. */
      priority: text('priority').notNull().default('normal'),
      subject: text('subject').notNull(),
      body: text('body').notNull(),
      /** The record the notification is about, its display label and where it opens. */
      recordType: text('record_type'),
      recordId: uuid('record_id'),
      recordLabel: text('record_label'),
      link: text('link').notNull(),
      dueAt: timestamp('due_at', { withTimezone: true }),
      /** The event name, or `timer.due-soon` / `timer.overdue` for reminders. */
      trigger: text('trigger').notNull(),
      dedupeKey: text('dedupe_key').notNull(),
      /** Template and the subscription or escalation table that produced it, with versions (PR5). */
      templateKey: text('template_key').notNull(),
      templateVersion: integer('template_version').notNull(),
      ruleRef: text('rule_ref').notNull(),
      readAt: timestamp('read_at', { withTimezone: true }),
      dismissedAt: timestamp('dismissed_at', { withTimezone: true }),
      /** null: no e-mail; queued: a delivery was created; digest: waits for the daily digest; digested. */
      emailState: text('email_state'),
    },
    (t) => [
      uniqueIndex('notification_dedupe_uq').on(t.agencyId, t.recipientUserId, t.dedupeKey),
      index('notification_inbox_idx').on(t.recipientUserId, t.createdAt),
      index('notification_unread_idx')
        .on(t.recipientUserId)
        .where(sql`read_at is null and dismissed_at is null`),
      index('notification_record_idx').on(t.recordType, t.recordId),
      tenantIsolation('notification'),
    ],
  )
  .enableRLS();

/**
 * One e-mail to send (the e-mail channel's outbox). The worker sends it through the configured
 * adapter, retries with back-off and dead-letters after the last attempt, like the event outbox
 * (increment 129). The content is rendered when the row is made; it carries no child's name in
 * the subject (BR-NOTIF-004).
 */
export const delivery = notifySchema
  .table(
    'delivery',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      /** The notification (immediate e-mail) or null (a digest of several). */
      notificationId: uuid('notification_id'),
      recipientUserId: uuid('recipient_user_id').notNull(),
      channel: text('channel').notNull().default('email'),
      toAddress: text('to_address').notNull(),
      subject: text('subject').notNull(),
      body: text('body').notNull(),
      /** pending | sent | dead */
      status: text('status').notNull().default('pending'),
      attempts: integer('attempts').notNull().default(0),
      /** Not before (quiet hours, back-off). */
      nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }),
      lastError: text('last_error'),
      sentAt: timestamp('sent_at', { withTimezone: true }),
      deadLetteredAt: timestamp('dead_lettered_at', { withTimezone: true }),
    },
    (t) => [
      index('delivery_pending_idx')
        .on(t.nextAttemptAt)
        .where(sql`status = 'pending'`),
      index('delivery_notification_idx').on(t.notificationId),
      tenantIsolation('delivery'),
    ],
  )
  .enableRLS();

/** Per notification type: in-app on or off, e-mail off, immediate or in the daily digest. */
export interface TypePreference {
  readonly inApp: boolean;
  readonly email: 'off' | 'immediate' | 'daily';
}

/** A user's notification preferences (one row per user), within what the agency allows. */
export const preference = notifySchema
  .table(
    'preference',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      userId: uuid('user_id').notNull(),
      types: jsonb('types').$type<Record<string, TypePreference>>().notNull().default({}),
      /** Quiet hours in the agency's time zone, HH:MM, both null for none. E-mail waits; in-app does not. */
      quietStart: text('quiet_start'),
      quietEnd: text('quiet_end'),
    },
    (t) => [uniqueIndex('preference_user_uq').on(t.agencyId, t.userId), tenantIsolation('preference')],
  )
  .enableRLS();
