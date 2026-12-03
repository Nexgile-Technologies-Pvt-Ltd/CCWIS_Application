import type { Sql } from '@/core/db/driver';
import * as brief from '@/core/db/repos/briefcase';
import type { BriefcaseCase, CaseKind, NotificationRow, TimerView } from '@/core/api/types';
import type { ServiceContext } from '@/services/context';

/**
 * MOB-NOTE-01 (MA14 a): the worker's CCWIS notifications, refreshed at each sync. The sync engine
 * stores them from the briefcase and the change feed (src/core/sync/pull.ts); this module reads
 * them for the Alerts screen. Rows are CCWIS's NotificationView (inbox.service.ts).
 *
 * Marking one read is kept on the device: the mobile API (API contract §3) has no call for it, and
 * CCWIS's own POST /notifications/read is outside /api/v1/mobile.
 */

export type Alert = NotificationRow & { read: boolean };

export async function listAlerts(db: Sql): Promise<Alert[]> {
  const rows = await brief.listNotifications(db);
  return rows.sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt));
}

export async function unreadCount(db: Sql): Promise<number> {
  const r = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM notification WHERE read = 0');
  return r?.n ?? 0;
}

export async function markAlertRead(ctx: Pick<ServiceContext, 'db'>, id: string): Promise<void> {
  await brief.markNotificationRead(ctx.db, id);
  ctx.db.touch('notification');
}

export async function markAllAlertsRead(ctx: Pick<ServiceContext, 'db'>): Promise<void> {
  await ctx.db.run('UPDATE notification SET read = 1 WHERE read = 0');
  ctx.db.touch('notification');
}

/** Where an alert leads in the app: a record on the device, or nowhere (the alert is shown alone). */
export type AlertTarget =
  | { kind: 'case'; caseKind: CaseKind; caseId: string; onDevice: boolean }
  | { kind: 'person'; personId: string; onDevice: boolean }
  | { kind: 'none' };

/**
 * The record an alert names, by CCWIS's record types (recordLink in
 * apps/api/src/modules/workflow/workflow.api.ts): investigation and investigation.case are CPS
 * cases, casework.service-case a service case, person a person. Other records are not in the app.
 */
export async function alertTarget(db: Sql, a: Pick<NotificationRow, 'recordType' | 'recordId'>): Promise<AlertTarget> {
  if (!a.recordType || !a.recordId) return { kind: 'none' };
  const caseKind: CaseKind | null =
    a.recordType === 'investigation' || a.recordType === 'investigation.case'
      ? 'cps'
      : a.recordType === 'casework.service-case'
        ? 'service'
        : null;
  if (caseKind) return { kind: 'case', caseKind, caseId: a.recordId, onDevice: !!(await brief.getCase(db, caseKind, a.recordId)) };
  if (a.recordType === 'person') return { kind: 'person', personId: a.recordId, onDevice: !!(await brief.getPerson(db, a.recordId)) };
  return { kind: 'none' };
}

/**
 * MOB-NOTE-02 (MA6): what opening a new-assignment alert shows after unlock: the response time, the
 * call (report) number and the location, from the case the briefcase now holds. MA6's "report type"
 * is shown as the case pathway (investigation or alternative response), to be confirmed with the
 * Children's Division.
 */
export interface AssignmentDetails {
  caseNumber: string;
  caseLabel: string;
  responseTimer: TimerView | null;
  callNumber: string | null;
  location: string | null;
  pathway: string | null;
}

export function assignmentDetails(c: BriefcaseCase): AssignmentDetails {
  const timer = c.timers.find((t) => t.key === 'face-to-face') ?? [...c.timers].sort((x, y) => Date.parse(x.dueAt) - Date.parse(y.dueAt))[0] ?? null;
  return {
    caseNumber: c.caseNumber,
    caseLabel: c.caseLabel,
    responseTimer: timer,
    callNumber: c.intakeSummary?.reportNumber ?? null,
    location: c.visitAddress?.trim() || null,
    pathway: c.pathway,
  };
}
