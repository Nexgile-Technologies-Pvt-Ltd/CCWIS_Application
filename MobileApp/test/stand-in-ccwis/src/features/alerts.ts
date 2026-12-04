// Stand-in CCWIS alerts: in-app notifications and the push channel (server change C10), for MOB-NOTE-01..03
// and the safety alerts of MOB-SAFE-01/02. Synthetic data only.
import { randomUUID } from 'node:crypto';
import type { CaseKind, NotificationRow } from '../../../../src/core/api/types';
import { toZonedIso } from '../../../../src/core/util/time';
import { registerAdmin } from '../server';
import { afterServerLoads } from './deferred';
import { findCase } from '../views';
import type { StandInState } from '../state';

/** What the stand-in's push sender (C10) sent to a device: never case data (MOB-SEC-05; D15 "New item"). */
export interface StandInPush {
  id: string;
  userId: string;
  deviceId: string;
  token: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  priority: 'normal' | 'high';
  channelId: string;
  at: string;
}

/** CCWIS's record links (recordLink in apps/api/src/modules/workflow/workflow.api.ts). */
export function recordLink(recordType: string, recordId: string): string {
  if (recordType === 'investigation' || recordType === 'investigation.case') return `/app/investigation/cases/${recordId}`;
  if (recordType === 'casework.service-case') return `/app/casework/cases/${recordId}`;
  if (recordType === 'person') return `/app/persons/${recordId}`;
  return '/app/home';
}

export function caseRecordType(kind: CaseKind): string {
  return kind === 'cps' ? 'investigation.case' : 'casework.service-case';
}

export function pushes(state: StandInState): StandInPush[] {
  return Object.values((state.records['push'] ?? {}) as Record<string, StandInPush>).sort((a, b) => a.at.localeCompare(b.at));
}

/** C10: one push per active device of the user that registered a push token. Text is fixed (D15). */
export function sendPush(state: StandInState, userId: string, now: number, priority: 'normal' | 'high'): StandInPush[] {
  const store = (state.records['push'] ??= {}) as Record<string, StandInPush>;
  const sent: StandInPush[] = [];
  for (const d of Object.values(state.devices)) {
    if (d.userId !== userId || d.status !== 'active' || !d.pushToken) continue;
    const p: StandInPush = {
      id: randomUUID(),
      userId,
      deviceId: d.deviceId,
      token: d.pushToken,
      title: 'CCWIS Field',
      body: 'New item',
      data: {},
      priority,
      channelId: 'ccwis-alerts',
      at: new Date(now).toISOString(),
    };
    store[p.id] = p;
    sent.push(p);
  }
  return sent;
}

type NewNotification = Pick<NotificationRow, 'type' | 'typeLabel' | 'priority' | 'subject' | 'body' | 'recordType' | 'recordId' | 'recordLabel'> & {
  dueAt?: string | null;
};

/** Adds an in-app notification (CCWIS's NotificationView) and pushes "New item" to the user's devices. */
export function notifyUser(state: StandInState, userId: string, n: NewNotification, now: number): NotificationRow {
  const row = {
    id: randomUUID(),
    ...n,
    source: 'system',
    link: n.recordType && n.recordId ? recordLink(n.recordType, n.recordId) : '/app/notifications',
    dueAt: n.dueAt ?? null,
    receivedAt: toZonedIso(now, state.timeZone),
    read: false,
    readAt: null,
  };
  state.notifications.push({ ...row, userId });
  sendPush(state, userId, now, n.priority === 'urgent' || n.priority === 'high' ? 'high' : 'normal');
  return row;
}

// Test switches under /__stand-in/alerts/... (API contract §12).
afterServerLoads(() =>
  registerAdmin((state, req, now) => {
    if (req.sub === '/alerts/pushes' && req.method === 'GET') return { status: 200, body: { pushes: pushes(state) } };
    if (req.sub === '/alerts/assign' && req.method === 'POST') {
      // A case assigned to a worker, as CCWIS's investigation-opened and service-case-assigned rules do
      // (packages/model/src/defaults/notify.ts, template case-assigned); `emergency` marks an emergency
      // report (BA1072), sent at once with urgent priority.
      const b = req.body as { caseKind?: CaseKind; caseId?: string; to?: string; emergency?: boolean };
      const c = b.caseKind && b.caseId ? findCase(state, b.caseKind, b.caseId) : undefined;
      const to = state.users.find((u) => u.username === (b.to ?? 'worker1'));
      if (!c || !to) return { status: 404, body: { error: 'no such case or user' } };
      c.workerId = to.id;
      c.removedBy = c.removedBy.filter((u) => u !== to.id);
      c.version += 1;
      const actor = state.users.find((u) => u.id === c.supervisorId);
      const row = notifyUser(
        state,
        to.id,
        {
          type: 'assignment',
          typeLabel: 'Assignment',
          priority: b.emergency ? 'urgent' : 'high',
          subject: `Assigned to you: ${c.caseNumber}`,
          body: `${actor?.displayName ?? 'A supervisor'} assigned ${c.caseNumber} to you.`,
          recordType: caseRecordType(c.kind),
          recordId: c.id,
          recordLabel: c.caseNumber,
        },
        now,
      );
      return { status: 200, body: { notification: row, pushes: pushes(state).filter((p) => p.userId === to.id) } };
    }
    return undefined;
  }),
);
