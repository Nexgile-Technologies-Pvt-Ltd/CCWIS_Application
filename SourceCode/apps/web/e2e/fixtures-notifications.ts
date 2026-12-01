/** Synthetic notification inbox fixtures (increment 162). No real data. */
import { CASE } from './fixtures-cps-ir';

const now = Date.now();
const iso = (hours: number) => new Date(now + hours * 3_600_000).toISOString();

export const NOTIFICATIONS = [
  {
    id: '0199c000-0000-7000-8000-000000162001',
    type: 'timer-overdue',
    typeLabel: 'Overdue',
    source: 'system',
    priority: 'high',
    subject: 'Overdue: Face-to-face contact with alleged victim · CPS-26-00101',
    body: 'Face-to-face contact with alleged victim · CPS-26-00101 was due 10/31/2026 and is still open.',
    recordType: 'investigation',
    recordId: CASE.id,
    recordLabel: 'CPS-26-00101',
    link: `/app/investigation/cases/${CASE.id}`,
    dueAt: iso(-26),
    receivedAt: iso(-2),
    read: false,
    readAt: null,
  },
  {
    id: '0199c000-0000-7000-8000-000000162002',
    type: 'assignment',
    typeLabel: 'Assignment',
    source: 'system',
    priority: 'high',
    subject: 'Assigned to you: CPS-26-00101',
    body: 'SYN Case Supervisor assigned CPS-26-00101 to you.',
    recordType: 'investigation.case',
    recordId: CASE.id,
    recordLabel: 'CPS-26-00101',
    link: `/app/investigation/cases/${CASE.id}`,
    dueAt: null,
    receivedAt: iso(-30),
    read: true,
    readAt: iso(-29),
  },
];

export const NOTIFICATION_PAGE = {
  items: NOTIFICATIONS,
  total: NOTIFICATIONS.length,
  unread: 1,
  page: 1,
  pageSize: 25,
};

export const NOTIFICATION_PREFERENCES = {
  version: 1,
  types: [
    { type: 'approval-request', label: 'Waiting for approval', mandatory: true, inApp: true, email: 'off' },
    { type: 'assignment', label: 'Assignment', mandatory: false, inApp: true, email: 'off' },
    { type: 'timer-due-soon', label: 'Due soon', mandatory: false, inApp: true, email: 'daily' },
    { type: 'timer-overdue', label: 'Overdue', mandatory: true, inApp: true, email: 'immediate' },
  ],
  quietStart: '22:00',
  quietEnd: '07:00',
  allowed: { email: true, digest: true, quietHours: true },
};
