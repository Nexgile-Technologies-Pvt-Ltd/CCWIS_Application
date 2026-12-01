import { ValidationError } from '@ccwis/contracts';
import { mergeFields, type NotificationTemplate } from './template.js';

/**
 * Notification rules (increment 162; phase 2 §4.6): the pure parts of subscriptions, escalation,
 * preferences and quiet hours. The API resolves recipients and writes rows; the rules decide.
 */

/**
 * One audience term of a subscription, e.g. `assignment:supervisor`, `payload:submittedBy`,
 * `capability:investigation.case.approve@area`, `role:director`, `owner`.
 */
export interface AudienceTerm {
  readonly kind: 'assignment' | 'payload' | 'capability' | 'role' | 'owner';
  /** The responsibility, payload field, permission key or role key ('' for owner). */
  readonly value: string;
  /** `@area`: only users whose home unit is in the record's area (BR-NOTIF-008). */
  readonly area: boolean;
}

const KINDS = new Set<AudienceTerm['kind']>(['assignment', 'payload', 'capability', 'role', 'owner']);
const VALUE = /^[A-Za-z0-9_.*-]*$/;

/**
 * Parses an audience: terms separated by `|` are alternatives (the first that yields anyone wins),
 * so `payload:assignedTo|assignment:supervisor` is "the supervisor the worker chose, else the case
 * supervisor". A malformed audience is a configuration error.
 */
export function parseAudience(spec: string): AudienceTerm[] {
  const terms = spec
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!terms.length) throw invalid(spec);
  return terms.map((term) => {
    const [body = '', qualifier] = term.split('@');
    const [kind = '', value = ''] = body.split(':');
    if (!KINDS.has(kind as AudienceTerm['kind']) || !VALUE.test(value)) throw invalid(spec);
    if (qualifier !== undefined && qualifier !== 'area') throw invalid(spec);
    if (kind !== 'owner' && !value) throw invalid(spec);
    return { kind: kind as AudienceTerm['kind'], value, area: qualifier === 'area' };
  });
}

const invalid = (spec: string) =>
  new ValidationError(`Notification audience "${spec}" is not valid`, [
    { field: 'audience', code: 'AUDIENCE_INVALID', message: `Audience "${spec}" is not valid` },
  ]);

/** Merge fields an e-mail subject may use: no names of children or families there (BR-NOTIF-004, PR12). */
export const SAFE_SUBJECT_FIELDS = ['recordLabel', 'typeLabel', 'dueDate', 'count'] as const;

/** Refuses an e-mail template whose subject uses any other merge field. */
export function assertSafeEmailSubject(template: NotificationTemplate): void {
  const allowed = new Set<string>(SAFE_SUBJECT_FIELDS);
  const subjectOnly: NotificationTemplate = { ...template, body: '' };
  const unsafe = mergeFields(subjectOnly).filter((f) => !allowed.has(f));
  if (unsafe.length) {
    throw new ValidationError(
      `E-mail subject of ${template.key} uses fields that may identify a person`,
      unsafe.map((field) => ({
        field,
        code: 'SUBJECT_FIELD_NOT_ALLOWED',
        message: `${field} is not allowed`,
      })),
    );
  }
}

export type EmailChoice = 'off' | 'immediate' | 'daily';

/** What the agency sets for a notification type (`notify.type-settings`). */
export interface TypeSettings {
  /** In-app cannot be turned off by the user. */
  readonly mandatory: boolean;
  /** The e-mail choice of a user who has not chosen. */
  readonly email: EmailChoice;
}

/** What the agency allows (`notify.settings`). */
export interface AgencyAllowance {
  readonly emailEnabled: boolean;
  readonly digestAllowed: boolean;
}

/** The channels one notification goes to for one user. */
export function channelsFor(
  type: TypeSettings,
  chosen: { readonly inApp?: boolean; readonly email?: EmailChoice } | undefined,
  agency: AgencyAllowance,
): { inApp: boolean; email: EmailChoice } {
  const inApp = type.mandatory || chosen?.inApp !== false;
  let email: EmailChoice = agency.emailEnabled ? (chosen?.email ?? type.email) : 'off';
  if (email === 'daily' && !agency.digestAllowed) email = 'immediate';
  return { inApp, email };
}

/** An escalation level from `notify.escalation`: who is told how long after the due time. */
export interface EscalationLevel {
  readonly level: number;
  readonly afterHours: number;
  readonly audience: string;
}

/** The levels a timer has reached at `now` (a timer not yet due reaches none). */
export function levelsReached(dueAt: Date, now: Date, levels: readonly EscalationLevel[]): EscalationLevel[] {
  const overdueHours = (now.getTime() - dueAt.getTime()) / 3_600_000;
  if (overdueHours < 0) return [];
  return levels.filter((l) => overdueHours >= l.afterHours).sort((a, b) => a.level - b.level);
}

/** Due within `hours` and not yet due: the "due soon" reminder applies. */
export const isDueSoon = (dueAt: Date, now: Date, hours: number): boolean =>
  hours > 0 && dueAt.getTime() > now.getTime() && dueAt.getTime() - now.getTime() <= hours * 3_600_000;

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Minutes since midnight of "HH:MM", or null when it is not a time. */
export const minutesOf = (hhmm: string | null | undefined): number | null => {
  const m = HHMM.exec(hhmm ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** The local wall-clock minutes of an instant in an IANA time zone. */
function localMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get('hour') * 60 + get('minute');
}

/**
 * Quiet hours: when `at` falls inside [start, end) local time (the range may cross midnight), the
 * instant the quiet hours end; otherwise null. E-mail waits until then; in-app is never held.
 */
export function quietUntil(
  at: Date,
  timeZone: string,
  start: string | null | undefined,
  end: string | null | undefined,
): Date | null {
  const s = minutesOf(start);
  const e = minutesOf(end);
  if (s === null || e === null || s === e) return null;
  const now = localMinutes(at, timeZone);
  const inside = s < e ? now >= s && now < e : now >= s || now < e;
  if (!inside) return null;
  const wait = (e - now + 24 * 60) % (24 * 60);
  return new Date(Math.floor(at.getTime() / 60_000) * 60_000 + wait * 60_000);
}
