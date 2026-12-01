import { notification, preference, type TypePreference } from '@ccwis/db';
import { minutesOf } from '@ccwis/engine-notify';
import { ValidationError } from '@ccwis/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, inArray, isNotNull, isNull, type SQL } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { NOTIFY_TABLES } from '../notify.api.js';
import { NotifyConfig } from './notify-config.js';

export type InboxState = 'unread' | 'read' | 'all';

export interface InboxQuery {
  readonly state: InboxState;
  readonly source?: 'system' | 'external' | undefined;
  readonly recordId?: string | undefined;
  readonly page: number;
  readonly pageSize: number;
}

export interface NotificationView {
  readonly id: string;
  readonly type: string;
  readonly typeLabel: string;
  readonly source: string;
  readonly priority: string;
  readonly subject: string;
  readonly body: string;
  readonly recordType: string | null;
  readonly recordId: string | null;
  readonly recordLabel: string | null;
  readonly link: string;
  readonly dueAt: string | null;
  readonly receivedAt: string;
  readonly read: boolean;
  readonly readAt: string | null;
}

export interface PreferencesInput {
  readonly types: Readonly<Record<string, TypePreference>>;
  readonly quietStart: string | null;
  readonly quietEnd: string | null;
}

/**
 * The user's own inbox and preferences (increment 162; BR-NOTIF-001; page `notifications`,
 * `work-notification-preferences`). Every query is limited to the signed-in user's rows: nobody
 * reads or changes another user's notifications. Dismissing keeps the row (DM8).
 */
@Injectable()
export class InboxService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly config: NotifyConfig,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  private mine(actor: ActorContext, ...more: (SQL | undefined)[]) {
    return and(eq(notification.recipientUserId, actor.userId), isNull(notification.dismissedAt), ...more);
  }

  list(actor: ActorContext, q: InboxQuery) {
    return this.uow.run(actor, async (tx) => {
      const where = this.mine(
        actor,
        q.state === 'unread' ? isNull(notification.readAt) : undefined,
        q.state === 'read' ? isNotNull(notification.readAt) : undefined,
        q.source ? eq(notification.source, q.source) : undefined,
        q.recordId ? eq(notification.recordId, q.recordId) : undefined,
      );
      const rows = await tx.db
        .select()
        .from(notification)
        .where(where)
        .orderBy(desc(notification.createdAt))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize);
      const [total] = await tx.db.select({ n: count() }).from(notification).where(where);
      const labels = new Map(
        (await this.codes.values(tx, NOTIFY_TABLES.types).catch(() => [])).map((v) => [v.key, v.label]),
      );
      return {
        items: rows.map((r): NotificationView => ({
          id: r.id,
          type: r.type,
          typeLabel: labels.get(r.type) ?? r.type,
          source: r.source,
          priority: r.priority,
          subject: r.subject,
          body: r.body,
          recordType: r.recordType,
          recordId: r.recordId,
          recordLabel: r.recordLabel,
          link: r.link,
          dueAt: r.dueAt?.toISOString() ?? null,
          receivedAt: r.createdAt.toISOString(),
          read: !!r.readAt,
          readAt: r.readAt?.toISOString() ?? null,
        })),
        total: total?.n ?? 0,
        unread: await this.unreadIn(tx, actor),
        page: q.page,
        pageSize: q.pageSize,
      };
    });
  }

  unread(actor: ActorContext): Promise<{ unread: number }> {
    return this.uow.run(actor, async (tx) => ({ unread: await this.unreadIn(tx, actor) }));
  }

  private async unreadIn(tx: Tx, actor: ActorContext): Promise<number> {
    const [row] = await tx.db
      .select({ n: count() })
      .from(notification)
      .where(this.mine(actor, isNull(notification.readAt)));
    return row?.n ?? 0;
  }

  /** Marks the user's notifications read or unread, or dismisses them; returns how many changed. */
  change(actor: ActorContext, ids: readonly string[] | 'all', action: 'read' | 'unread' | 'dismiss') {
    return this.uow.run(actor, async (tx) => {
      const set =
        action === 'read'
          ? { readAt: tx.now }
          : action === 'unread'
            ? { readAt: null }
            : { dismissedAt: tx.now };
      const target =
        action === 'read'
          ? isNull(notification.readAt)
          : action === 'unread'
            ? isNotNull(notification.readAt)
            : undefined;
      const changed = await tx.db
        .update(notification)
        .set({ ...set, updatedBy: actor.userId, updatedAt: tx.now })
        .where(this.mine(actor, ids === 'all' ? undefined : inArray(notification.id, [...ids]), target))
        .returning({ id: notification.id, link: notification.link });
      if (changed.length)
        await tx.audit({
          action: `notify.${action}`,
          entityType: 'notify.notification',
          entityId: actor.userId,
          after: { ids: changed.map((c) => c.id) },
        });
      return { changed: changed.length, unread: await this.unreadIn(tx, actor) };
    });
  }

  /** Opening a notification marks it read and returns where it goes (BR-NOTIF-001 acceptance). */
  open(actor: ActorContext, id: string) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db
        .select({ link: notification.link, readAt: notification.readAt })
        .from(notification)
        .where(and(eq(notification.id, id), eq(notification.recipientUserId, actor.userId)));
      if (!row) return null;
      if (!row.readAt) {
        await tx.db
          .update(notification)
          .set({ readAt: tx.now, updatedBy: actor.userId, updatedAt: tx.now })
          .where(and(eq(notification.id, id), eq(notification.recipientUserId, actor.userId)));
        await tx.audit({ action: 'notify.read', entityType: 'notify.notification', entityId: id });
      }
      return { id, link: row.link };
    });
  }

  preferences(actor: ActorContext) {
    return this.uow.run(actor, (tx) => this.preferencesIn(tx, actor));
  }

  private async preferencesIn(tx: Tx, actor: ActorContext) {
    const [row] = await tx.db.select().from(preference).where(eq(preference.userId, actor.userId));
    const types = [];
    for (const v of await this.codes.values(tx, NOTIFY_TABLES.types).catch(() => [])) {
      const settings = await this.config.typeSettings(tx, v.key);
      const chosen = row?.types[v.key];
      types.push({
        type: v.key,
        label: v.label,
        mandatory: settings.mandatory,
        inApp: settings.mandatory || chosen?.inApp !== false,
        email: chosen?.email ?? settings.email,
      });
    }
    return {
      version: row?.version ?? 0,
      types,
      quietStart: row?.quietStart ?? null,
      quietEnd: row?.quietEnd ?? null,
      allowed: {
        email: (await this.config.setting(tx, 'email-enabled')) === true,
        digest: (await this.config.setting(tx, 'digest-allowed')) === true,
        quietHours: (await this.config.setting(tx, 'quiet-hours-allowed')) === true,
      },
    };
  }

  /** Saves the user's choices within what the agency allows (mandatory in-app stays on). */
  savePreferences(actor: ActorContext, input: PreferencesInput, expected: number) {
    return this.uow.run(actor, async (tx) => {
      const current = await this.preferencesIn(tx, actor);
      assertVersion(current.version, expected, 'preferences');
      const known = new Map(current.types.map((t) => [t.type, t]));
      const problems = Object.keys(input.types)
        .filter((k) => !known.has(k))
        .map((field) => ({
          field: `types.${field}`,
          code: 'UNKNOWN_TYPE',
          message: 'Not a notification type',
        }));
      if (!current.allowed.digest)
        for (const [k, v] of Object.entries(input.types))
          if (v.email === 'daily')
            problems.push({
              field: `types.${k}.email`,
              code: 'DIGEST_NOT_ALLOWED',
              message: 'The daily digest is not available',
            });
      const quiet = input.quietStart || input.quietEnd;
      if (
        quiet &&
        (!current.allowed.quietHours ||
          minutesOf(input.quietStart) === null ||
          minutesOf(input.quietEnd) === null)
      )
        problems.push({
          field: 'quietStart',
          code: 'QUIET_HOURS_INVALID',
          message: 'Give both times as HH:MM',
        });
      if (problems.length) throw new ValidationError('Check the highlighted preferences.', problems);
      const types: Record<string, TypePreference> = {};
      for (const [k, v] of Object.entries(input.types))
        types[k] = { inApp: known.get(k)!.mandatory || v.inApp, email: v.email };
      const values = {
        types,
        quietStart: quiet ? input.quietStart : null,
        quietEnd: quiet ? input.quietEnd : null,
        updatedBy: actor.userId,
        updatedAt: tx.now,
      };
      const [saved] = current.version
        ? await tx.db
            .update(preference)
            .set({ ...values, version: current.version + 1 })
            .where(and(eq(preference.userId, actor.userId), eq(preference.version, current.version)))
            .returning({ id: preference.id, version: preference.version })
        : await tx.db
            .insert(preference)
            .values({
              ...values,
              agencyId: actor.agencyId,
              userId: actor.userId,
              version: 1,
              createdBy: actor.userId,
            })
            .onConflictDoNothing()
            .returning({ id: preference.id, version: preference.version });
      if (!saved) assertVersion(current.version + 1, current.version, 'preferences');
      await tx.audit({
        action: 'notify.preferences-saved',
        entityType: 'notify.preference',
        entityId: saved!.id,
        after: values,
      });
      return this.preferencesIn(tx, actor);
    });
  }
}
