import { describe, expect, it } from 'vitest';
import type { NotificationItem } from '../../core/api/notifications-api';
import type { SearchRow } from './search-fallback';
import { foundByType, recentNotices } from './search-figures';

const row = (type: SearchRow['type']): SearchRow => ({
  type,
  title: 'SYN title',
  detail: '',
  link: '/app/search',
  status: '',
});

const notice = (id: string, receivedAt: string, read: boolean): NotificationItem => ({
  id,
  type: 'assignment',
  typeLabel: 'Assignment',
  source: 'system',
  priority: 'normal',
  subject: `SYN subject ${id}`,
  body: '',
  recordType: null,
  recordId: null,
  recordLabel: null,
  link: '/app/home',
  dueAt: null,
  receivedAt,
  read,
  readAt: null,
});

describe('search figures (increment 197)', () => {
  it('counts the results on the page and each type found, in the filter order', () => {
    const items = foundByType([row('case'), row('person'), row('case')]);
    expect(items.map((i) => [i.key, i.value])).toEqual([
      ['all', 3],
      ['person', 1],
      ['case', 2],
    ]);
  });

  it('shows only the total when nothing is found', () => {
    expect(foundByType([]).map((i) => i.key)).toEqual(['all']);
  });
});

describe('search rail recent activity (increment 256)', () => {
  it('lists the three latest notifications, newest first, with no link and unread in words', () => {
    const items = recentNotices([
      notice('SYN-1', '2026-11-01T10:00:00Z', true),
      notice('SYN-2', '2026-11-04T10:00:00Z', false),
      notice('SYN-3', '2026-11-03T10:00:00Z', true),
      notice('SYN-4', '2026-11-02T10:00:00Z', true),
    ]);
    expect(items.map((i) => i.key)).toEqual(['SYN-2', 'SYN-3', 'SYN-4']);
    expect(items[0]!.detail).toMatch(/^Assignment · Unread · /);
    expect(items[1]!.detail).not.toContain('Unread');
    expect(items.every((i) => i.link === undefined)).toBe(true);
  });

  it('is empty when the inbox is empty', () => {
    expect(recentNotices([])).toEqual([]);
  });
});
