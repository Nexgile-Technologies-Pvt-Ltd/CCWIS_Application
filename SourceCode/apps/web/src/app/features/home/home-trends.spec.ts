import { describe, expect, it } from 'vitest';
import type { QueueItem, QueueView } from '../../core/api/ccwis-api';
import { dueByDay, perDay } from './home-trends';

const day = (iso: string) => iso.slice(0, 10);
const item = (group: QueueItem['group'], dueAt: string | null): QueueItem => ({
  id: `SYN-${group}-${dueAt}`,
  group,
  kind: 'timer',
  title: 'SYN item',
  detail: '',
  dueAt,
  link: '/app/home',
});

describe('workspace trends (increment 192)', () => {
  it('counts open work per day and leaves overdue and done work out', () => {
    const q: QueueView = {
      groups: {
        overdue: [item('overdue', '2026-10-30T10:00:00Z')],
        today: [item('today', '2026-11-02T15:00:00Z')],
        new: [item('new', '2026-11-04T09:00:00Z'), item('new', null)],
        upcoming: [item('upcoming', '2026-11-04T17:00:00Z')],
        done: [item('done', '2026-11-04T09:00:00Z')],
      },
      counts: { overdue: 1, today: 1, awaitingApproval: 0, mySubmissionsPending: 0 },
    };
    expect(dueByDay(q, day)).toEqual([
      { date: '2026-11-02', count: 1 },
      { date: '2026-11-04', count: 2 },
    ]);
    expect(dueByDay(null, day)).toEqual([]);
  });

  it('counts records per day over the window, oldest first', () => {
    const dates = [
      '2026-11-02T08:00:00Z',
      '2026-11-02T09:00:00Z',
      '2026-10-31T10:00:00Z',
      '2026-09-01T10:00:00Z',
    ];
    expect(perDay(dates, '2026-11-02', day, 3)).toEqual([1, 0, 2]);
  });
});
