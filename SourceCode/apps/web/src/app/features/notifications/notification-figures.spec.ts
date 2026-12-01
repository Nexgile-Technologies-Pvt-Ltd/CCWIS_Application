import { describe, expect, it } from 'vitest';
import type { NotificationItem, NotificationPreferences } from '../../core/api/notifications-api';
import { byEmail, byPriority, inboxGlance, preferenceGlance, unreadUrgent } from './notification-figures';

const NOW = Date.parse('2026-11-03T15:00:00Z');
const item = (over: Partial<NotificationItem>): NotificationItem => ({
  id: 'SYN-n',
  type: 'assignment',
  typeLabel: 'Assignment',
  source: 'system',
  priority: 'normal',
  subject: 'SYN subject',
  body: '',
  recordType: null,
  recordId: null,
  recordLabel: null,
  link: '/app/home',
  dueAt: null,
  receivedAt: '2026-11-03T10:00:00Z',
  read: false,
  readAt: null,
  ...over,
});
const value = (items: { key: string; value: string | number }[], key: string) =>
  items.find((i) => i.key === key)?.value;

describe('notification figures (increment 197)', () => {
  it('counts unread and total from the server, urgency and due dates on the page', () => {
    const g = inboxGlance(
      {
        items: [
          item({ priority: 'urgent', dueAt: '2026-11-05T00:00:00Z' }),
          item({ priority: 'high', dueAt: '2026-11-20T00:00:00Z' }),
          item({ dueAt: '2026-11-01T00:00:00Z' }),
        ],
        total: 40,
        unread: 7,
        page: 1,
        pageSize: 25,
      },
      NOW,
    );
    expect(value(g, 'u')).toBe(7);
    expect(value(g, 't')).toBe(40);
    expect(value(g, 'h')).toBe(2);
    expect(value(g, 'd')).toBe(1);
  });

  it('is zero before the inbox loads', () => {
    expect(inboxGlance(null, NOW).map((i) => i.value)).toEqual([0, 0, 0, 0]);
  });

  it('adds up the saved preferences', () => {
    const p: NotificationPreferences = {
      version: 1,
      types: [
        { type: 'a', label: 'A', mandatory: true, inApp: true, email: 'immediate' },
        { type: 'b', label: 'B', mandatory: false, inApp: false, email: 'daily' },
        { type: 'c', label: 'C', mandatory: false, inApp: true, email: 'off' },
      ],
      quietStart: null,
      quietEnd: null,
      allowed: { email: true, digest: true, quietHours: true },
    };
    expect(preferenceGlance(p).map((i) => i.value)).toEqual([2, 2, 1]);
    // Increment 256: the e-mail donut, empty choices left out.
    expect(byEmail(p).map((s) => [s.key, s.count])).toEqual([
      ['immediate', 1],
      ['daily', 1],
      ['off', 1],
    ]);
    expect(byEmail(null)).toEqual([]);
  });
});

describe('inbox rail (increment 256)', () => {
  it('counts the page by priority, most pressing first, leaving out empty priorities', () => {
    const slices = byPriority([
      item({ priority: 'normal' }),
      item({ priority: 'urgent' }),
      item({ priority: 'normal' }),
    ]);
    expect(slices.map((s) => [s.label, s.count, s.tone])).toEqual([
      ['Urgent', 1, 'error'],
      ['Normal', 2, 'info'],
    ]);
  });

  it('raises one alert, with no link, for urgent or high notifications not read', () => {
    const alerts = unreadUrgent([
      item({ priority: 'urgent' }),
      item({ priority: 'high' }),
      item({ priority: 'high', read: true }),
      item({ priority: 'normal' }),
    ]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.link).toBeUndefined();
    expect(alerts[0]!.detail).toBe('2 urgent or high notifications on this page are not read.');
    expect(unreadUrgent([item({ priority: 'urgent', read: true })])).toEqual([]);
  });
});
