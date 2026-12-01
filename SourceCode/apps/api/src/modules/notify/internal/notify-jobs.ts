import { calendarDateIn } from '@ccwis/contracts';
import { delivery, notification, preference } from '@ccwis/db';
import { type EscalationLevel, isDueSoon, levelsReached, quietUntil, render } from '@ccwis/engine-notify';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { ACCESS_RESOLVER, type AccessResolver } from '../../authz/authz.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { SCHEDULED_JOBS, type ScheduledJobs, TIMERS, type Timers } from '../../workflow/workflow.api.js';
import { NOTIFIER, type Notifier, NOTIFY_TABLES } from '../notify.api.js';
import { NotifyConfig } from './notify-config.js';

/** Reminders look this far ahead at most (a longer "due soon" is cut to a week). */
const HORIZON_MS = 7 * 86_400_000;

interface Level extends EscalationLevel {
  readonly type: string;
  readonly template: string;
  readonly priority: string;
  readonly index: number;
}

/**
 * Increment 162: the notification jobs, run by the job runner (cli/jobs.js).
 *
 * - `notify.timer-reminders`, every hour: "due soon" to the timer's owner (`notify.timer-reminders`)
 *   and the escalation levels of overdue timers (`notify.escalation`: owner and case supervisor when
 *   due, further levels after n hours). Each reminder and level goes once per timer, due date and
 *   recipient; a rescheduled timer reminds again.
 * - `notify.email-digest`, daily from the agency's digest hour: one e-mail per user listing how
 *   many notifications waited for the digest.
 */
@Injectable()
export class NotifyJobs implements OnModuleInit {
  constructor(
    private readonly config: NotifyConfig,
    @Inject(NOTIFIER) private readonly notifier: Notifier,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(SCHEDULED_JOBS) private readonly jobs: ScheduledJobs,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(ACCESS_RESOLVER) private readonly access: AccessResolver,
  ) {}

  onModuleInit(): void {
    this.jobs.register({
      key: 'notify.timer-reminders',
      due: async (tx) => tx.now.toISOString().slice(0, 13),
      run: (tx) => this.timerReminders(tx),
    });
    this.jobs.register({
      key: 'notify.email-digest',
      due: (tx) => this.digestDue(tx),
      run: (tx) => this.digest(tx),
    });
  }

  async timerReminders(tx: Tx): Promise<Record<string, number>> {
    const timers = await this.timers.openDue(tx, new Date(tx.now.getTime() + HORIZON_MS));
    const soonHours = new Map<string, { hours: number; ref: string }>();
    const levelsOf = new Map<string, { levels: Level[]; ref: string }>();
    let dueSoon = 0;
    let escalated = 0;
    for (const t of timers) {
      const key = t.key.split(':')[0] ?? t.key;
      if (!soonHours.has(key)) {
        const { rows, ref } = await this.config.rows(tx, NOTIFY_TABLES.timerReminders, { timer: key });
        soonHours.set(key, { hours: Number(rows[0]?.['dueSoonHours'] ?? 0), ref });
      }
      if (!levelsOf.has(key)) {
        const { rows, ref } = await this.config.rows(tx, NOTIFY_TABLES.escalation, { timer: key });
        levelsOf.set(key, {
          ref,
          levels: rows.map((r, index) => ({
            index,
            level: Number(r['level'] ?? 1),
            afterHours: Number(r['afterHours'] ?? 0),
            audience: String(r['audience'] ?? 'owner'),
            type: String(r['type'] ?? 'timer-overdue'),
            template: String(r['template'] ?? 'timer-overdue'),
            priority: String(r['priority'] ?? 'high'),
          })),
        });
      }
      const base = {
        record: { type: t.recordType, id: t.recordId },
        owner: t.ownerUserId,
        values: { title: t.label },
        dueAt: t.dueAt,
      };
      const soon = soonHours.get(key)!;
      if (isDueSoon(t.dueAt, tx.now, soon.hours))
        dueSoon += await this.notifier.notify(tx, {
          ...base,
          trigger: 'timer.due-soon',
          dedupeKey: `timer:${t.id}:due-soon:${t.dueAt.toISOString()}`,
          type: 'timer-due-soon',
          template: 'timer-due-soon',
          priority: 'normal',
          audience: 'owner',
          ruleRef: soon.ref,
        });
      const { levels, ref } = levelsOf.get(key)!;
      for (const l of levelsReached(t.dueAt, tx.now, levels) as Level[])
        escalated += await this.notifier.notify(tx, {
          ...base,
          trigger: 'timer.overdue',
          dedupeKey: `timer:${t.id}:level-${l.level}:${l.index}:${t.dueAt.toISOString()}`,
          type: l.type,
          template: l.template,
          priority: l.priority,
          audience: l.audience,
          ruleRef: ref,
        });
    }
    return { timers: timers.length, dueSoon, escalated };
  }

  /** Today (agency calendar) once the digest hour has passed. */
  private async digestDue(tx: Tx): Promise<string | null> {
    const hour = Number(await this.config.setting(tx, 'digest-hour'));
    const timeZone = await this.calendar.timeZone(tx);
    const local = Number(
      new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(tx.now),
    );
    return local >= hour ? calendarDateIn(tx.now, timeZone) : null;
  }

  async digest(tx: Tx): Promise<Record<string, number>> {
    const waiting = await tx.db
      .select({ id: notification.id, userId: notification.recipientUserId })
      .from(notification)
      .where(eq(notification.emailState, 'digest'))
      .limit(5000);
    if (!waiting.length) return { users: 0, notifications: 0 };
    const templates = await this.config.template(tx, 'digest');
    const people = await this.access.forUsers(
      tx,
      waiting.map((w) => w.userId),
    );
    const prefs = await tx.db
      .select()
      .from(preference)
      .where(inArray(preference.userId, [...people.keys()]));
    const timeZone = await this.calendar.timeZone(tx);
    let users = 0;
    for (const [userId, person] of people) {
      const ids = waiting.filter((w) => w.userId === userId).map((w) => w.id);
      if (templates && person.email) {
        const mail = render(templates.email, { count: String(ids.length) });
        const pref = prefs.find((p) => p.userId === userId);
        await tx.db.insert(delivery).values({
          agencyId: tx.actor.agencyId,
          recipientUserId: userId,
          toAddress: person.email,
          subject: mail.subject,
          body: mail.body,
          nextAttemptAt: quietUntil(tx.now, timeZone, pref?.quietStart, pref?.quietEnd),
          createdBy: tx.actor.userId,
          updatedBy: tx.actor.userId,
        });
        users++;
      }
      await tx.db
        .update(notification)
        .set({ emailState: 'digested', updatedBy: tx.actor.userId, updatedAt: tx.now })
        .where(and(inArray(notification.id, ids), eq(notification.emailState, 'digest')));
    }
    return { users, notifications: waiting.length };
  }
}
