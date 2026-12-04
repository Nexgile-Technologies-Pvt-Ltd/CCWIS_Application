import type { ActorContext, Tx } from '../../infrastructure/unit-of-work.js';

/**
 * Public contract of the `notify` module (increment 162; engineering-standard §1 "notify";
 * phase 2 §4.6). Core events become notifications through the `notify.subscriptions` decision
 * table, inside the publishing transaction; reminders and escalations come from the timers. Other
 * modules may also send a notification directly with a configured type and template.
 */
export interface NotifyRequest {
  /** The event name, or `timer.due-soon` / `timer.overdue`. */
  readonly trigger: string;
  /** Once per recipient: the same key never notifies the same user twice (BR-NOTIF-008). */
  readonly dedupeKey: string;
  /** Code value from `notification-type`. */
  readonly type: string;
  /** Key in `notify.templates`. */
  readonly template: string;
  readonly priority: string;
  /** Audience, see packages/model/src/defaults/notify.ts. */
  readonly audience: string;
  /** The record it is about: recipients must be able to read it. */
  readonly record: { readonly type: string; readonly id: string } | null;
  /** The timer's owner, for the `owner` audience. */
  readonly owner?: string | null;
  /** User ids an event carries, for `payload:<field>` audiences. */
  readonly payload?: Readonly<Record<string, unknown>>;
  /** Merge values beyond the standard ones (title, status, dueDate…). */
  readonly values?: Readonly<Record<string, string>>;
  readonly dueAt?: Date | null;
  /** The decision table (key@version) that asked for it (PR5). */
  readonly ruleRef: string;
}

export interface Notifier {
  /** Creates the notifications; returns how many users were notified (0 when nobody may be). */
  notify(tx: Tx, request: NotifyRequest): Promise<number>;
}
export const NOTIFIER = Symbol('NOTIFIER');

/** A notification in the user's inbox (GET /notifications). */
export interface InboxItem {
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

/** The signed-in user's inbox, newest first, for the CCWIS Field mobile app (MOB-NOTE-01). */
export interface InboxReader {
  list(
    actor: ActorContext,
    query: { readonly state: 'unread' | 'read' | 'all'; readonly page: number; readonly pageSize: number },
  ): Promise<{ readonly items: readonly InboxItem[] }>;
}
export const INBOX_READER = Symbol('INBOX_READER');

/** The decision tables and code tables the module reads. */
export const NOTIFY_TABLES = {
  subscriptions: 'notify.subscriptions',
  templates: 'notify.templates',
  typeSettings: 'notify.type-settings',
  settings: 'notify.settings',
  timerReminders: 'notify.timer-reminders',
  escalation: 'notify.escalation',
  types: 'notification-type',
} as const;

/**
 * Record types as timers and approvals name them, mapped to the subject types the read rules
 * (documents.api SUBJECT_ACCESS) and assignments use.
 */
export const SUBJECT_TYPE: Readonly<Record<string, string>> = { investigation: 'investigation.case' };
export const subjectTypeOf = (recordType: string): string => SUBJECT_TYPE[recordType] ?? recordType;
