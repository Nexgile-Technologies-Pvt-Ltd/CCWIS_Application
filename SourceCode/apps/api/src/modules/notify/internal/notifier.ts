import { calendarDateIn, ValidationError } from '@ccwis/contracts';
import { delivery, notification, preference } from '@ccwis/db';
import { assertSafeEmailSubject, channelsFor, quietUntil, render } from '@ccwis/engine-notify';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { RECORD_FACTS, type RecordFacts, recordLink } from '../../workflow/workflow.api.js';
import type { Notifier, NotifyRequest } from '../notify.api.js';
import { NotifyConfig, type TemplatePair } from './notify-config.js';
import { RecipientResolver } from './recipients.js';

const PRIORITIES = new Set(['low', 'normal', 'high', 'urgent']);

/**
 * Creates notifications (increment 162): resolves and access-filters the recipients, applies each
 * user's preferences within the agency's settings, renders the templates (no blank merge field) and
 * writes one inbox row per recipient, de-duplicated by key, plus the e-mail delivery (immediately,
 * after quiet hours, or in the daily digest). Runs in the caller's transaction (BR-SPLAN-010).
 *
 * Configuration problems (no recipient, no template, a merge field the template does not get) do
 * not block the business change: the notification is skipped and logged (BR-NOTIF-002).
 */
@Injectable()
export class DbNotifier implements Notifier {
  private readonly logger = new Logger('Notify');

  constructor(
    private readonly config: NotifyConfig,
    private readonly recipients: RecipientResolver,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(RECORD_FACTS) private readonly facts: RecordFacts,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  async notify(tx: Tx, req: NotifyRequest): Promise<number> {
    const notifyActor = (await this.config.setting(tx, 'notify-actor')) === true;
    const people = await this.recipients.resolve(tx, req, notifyActor);
    if (!people.length) {
      this.logger.log(`notification ${req.type} (${req.trigger}): no recipient may receive it; skipped`);
      return 0;
    }
    const templates = await this.config.template(tx, req.template);
    if (!templates) {
      this.logger.warn(`notification ${req.type}: template ${req.template} is not configured; skipped`);
      return 0;
    }
    const values = await this.values(tx, req);
    const rendered = this.render(templates, values);
    if (!rendered) return 0;
    const ctx = await this.context(tx, req, people);
    let created = 0;
    for (const person of people) {
      const pref = ctx.prefs.find((p) => p.userId === person.userId);
      const channels = channelsFor(ctx.typeSettings, pref?.types[req.type], ctx.agency);
      const email = rendered.email && person.email ? channels.email : 'off';
      if (!channels.inApp && email === 'off') continue;
      const id = await this.insert(tx, req, person.userId, {
        rendered: rendered.inApp,
        template: templates.inApp,
        recordLabel: values['recordLabel'] || null,
        // E-mail only (the user turned in-app off): kept out of the inbox.
        dismissedAt: channels.inApp ? null : tx.now,
        emailState: email === 'off' ? null : email === 'daily' ? 'digest' : 'queued',
      });
      if (!id) continue; // already notified (dedupe)
      created++;
      if (email === 'immediate' && rendered.email)
        await tx.db.insert(delivery).values({
          agencyId: tx.actor.agencyId,
          notificationId: id,
          recipientUserId: person.userId,
          toAddress: person.email,
          subject: rendered.email.subject,
          body: rendered.email.body,
          nextAttemptAt: ctx.quietAllowed
            ? quietUntil(tx.now, ctx.timeZone, pref?.quietStart, pref?.quietEnd)
            : null,
          createdBy: tx.actor.userId,
          updatedBy: tx.actor.userId,
        });
    }
    if (created && req.record)
      await tx.audit({
        action: 'notify.notified',
        entityType: req.record.type,
        entityId: req.record.id,
        after: { type: req.type, trigger: req.trigger, recipients: created, ruleRef: req.ruleRef },
      });
    return created;
  }

  /** The type's and the agency's settings, the recipients' preferences and the time zone. */
  private async context(tx: Tx, req: NotifyRequest, people: readonly { userId: string }[]) {
    return {
      typeSettings: await this.config.typeSettings(tx, req.type),
      agency: {
        emailEnabled: (await this.config.setting(tx, 'email-enabled')) === true,
        digestAllowed: (await this.config.setting(tx, 'digest-allowed')) === true,
      },
      quietAllowed: (await this.config.setting(tx, 'quiet-hours-allowed')) === true,
      prefs: await tx.db
        .select()
        .from(preference)
        .where(
          inArray(
            preference.userId,
            people.map((p) => p.userId),
          ),
        ),
      timeZone: await this.calendar.timeZone(tx),
    };
  }

  /** One inbox row; null when the recipient already has this notification (dedupe key). */
  private async insert(
    tx: Tx,
    req: NotifyRequest,
    recipientUserId: string,
    row: {
      rendered: { subject: string; body: string };
      template: { key: string; version: number };
      recordLabel: string | null;
      dismissedAt: Date | null;
      emailState: string | null;
    },
  ): Promise<string | null> {
    const [created] = await tx.db
      .insert(notification)
      .values({
        agencyId: tx.actor.agencyId,
        recipientUserId,
        type: req.type,
        priority: PRIORITIES.has(req.priority) ? req.priority : 'normal',
        subject: row.rendered.subject,
        body: row.rendered.body,
        recordType: req.record?.type ?? null,
        recordId: req.record?.id ?? null,
        recordLabel: row.recordLabel,
        link: req.record ? recordLink(req.record.type, req.record.id) : '/app/notifications',
        dueAt: req.dueAt ?? null,
        trigger: req.trigger,
        dedupeKey: req.dedupeKey,
        templateKey: row.template.key,
        templateVersion: row.template.version,
        ruleRef: req.ruleRef,
        dismissedAt: row.dismissedAt,
        emailState: row.emailState,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .onConflictDoNothing()
      .returning({ id: notification.id });
    return created?.id ?? null;
  }

  /** The standard merge values: record number, type label, who acted, due date in the agency's calendar. */
  private async values(tx: Tx, req: NotifyRequest): Promise<Record<string, string>> {
    const actorName = (await this.users.names(tx, [tx.actor.userId]))[tx.actor.userId] ?? 'CCWIS';
    const ownerName = req.owner ? ((await this.users.names(tx, [req.owner]))[req.owner] ?? '') : '';
    const recordLabel = req.record
      ? ((await this.facts.labelOf(tx, req.record.type, req.record.id)) ?? '')
      : '';
    const timeZone = await this.calendar.timeZone(tx);
    return {
      title: '',
      status: '',
      count: '',
      recordLabel,
      typeLabel: await this.config.typeLabel(tx, req.type),
      actorName,
      ownerName,
      dueDate: req.dueAt ? calendarDateIn(req.dueAt, timeZone) : '',
      ...req.values,
    };
  }

  private render(t: TemplatePair, values: Record<string, string>) {
    try {
      const inApp = render(t.inApp, values);
      let email: ReturnType<typeof render> | null = null;
      if (t.email.subject && t.email.body) {
        assertSafeEmailSubject(t.email);
        email = render(t.email, values);
      }
      return { inApp, email };
    } catch (err) {
      if (!(err instanceof ValidationError)) throw err;
      this.logger.warn(`notification template ${t.ref} ${t.inApp.key}: ${err.message}; skipped`);
      return null;
    }
  }
}
