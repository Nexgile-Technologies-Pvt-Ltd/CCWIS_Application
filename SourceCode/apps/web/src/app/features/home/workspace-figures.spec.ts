import { describe, expect, it } from 'vitest';
import type { QueueItem, QueueView, ReportRow } from '../../core/api/ccwis-api';
import {
  chipItems,
  dueLabel,
  firstName,
  greetingFor,
  openItems,
  percent,
  reportOf,
  sortItems,
  weekAtGlance,
  weekStart,
  workload,
} from './workspace-figures';

/** Increment 224: the intake worker's Workspace figures, from the queue and the user's reports. */
const NOW = Date.parse('2026-11-04T15:00:00Z'); // a Wednesday
const H = 3_600_000;
const at = (hours: number) => new Date(NOW + hours * H).toISOString();
const item = (
  id: string,
  group: QueueItem['group'],
  hours: number | null,
  link = '/app/home',
): QueueItem => ({
  id,
  group,
  kind: 'timer',
  title: `SYN task ${id}`,
  detail: '',
  dueAt: hours === null ? null : at(hours),
  link,
});
const QUEUE: QueueView = {
  groups: {
    overdue: [item('o1', 'overdue', -50), item('o2', 'overdue', -2)],
    today: [item('t1', 'today', 3)],
    new: [item('n1', 'new', null)],
    upcoming: [item('u1', 'upcoming', 30), item('u2', 'upcoming', 100)],
    done: [item('d1', 'done', -5)],
  },
  counts: { overdue: 2, today: 1, awaitingApproval: 0, mySubmissionsPending: 0 },
};
const day = (iso: string) => iso.slice(0, 10);

describe('workspace greeting', () => {
  it('greets by the time of day', () => {
    expect(greetingFor(0)).toBe('Good morning');
    expect(greetingFor(11)).toBe('Good morning');
    expect(greetingFor(12)).toBe('Good afternoon');
    expect(greetingFor(17)).toBe('Good afternoon');
    expect(greetingFor(18)).toBe('Good evening');
    expect(greetingFor(23)).toBe('Good evening');
  });

  it('uses the first name without the synthetic prefix', () => {
    expect(firstName('SYN Intake Worker')).toBe('Intake');
    expect(firstName('Avery Sample')).toBe('Avery');
    expect(firstName('')).toBe('');
  });
});

describe('work queue chips, sort and due pills', () => {
  it('counts each chip from the queue groups', () => {
    // CPS-032: All lists the recently completed work too.
    expect(chipItems(QUEUE, 'all').map((i) => i.id)).toEqual(['o1', 'o2', 't1', 'n1', 'u1', 'u2', 'd1']);
    expect(chipItems(QUEUE, 'overdue')).toHaveLength(2);
    expect(chipItems(QUEUE, 'soon').map((i) => i.id)).toEqual(['t1', 'n1', 'u1', 'u2']);
    expect(chipItems(QUEUE, 'done').map((i) => i.id)).toEqual(['d1']);
    expect(chipItems(null, 'all')).toEqual([]);
  });

  it('sorts by due date (no date last) or by name', () => {
    const items = openItems(QUEUE);
    expect(sortItems(items, 'due-asc').map((i) => i.id)).toEqual(['o1', 'o2', 't1', 'u1', 'u2', 'n1']);
    expect(sortItems(items, 'due-desc')[0]?.id).toBe('n1');
    expect(sortItems(items, 'title').map((i) => i.id)).toEqual(['n1', 'o1', 'o2', 't1', 'u1', 'u2']);
  });

  it('says how late or how soon in whole days', () => {
    expect(dueLabel(at(-50), NOW)).toBe('2 days overdue');
    expect(dueLabel(at(-2), NOW)).toBe('1 day overdue');
    expect(dueLabel(at(3), NOW)).toBe('Due today');
    expect(dueLabel(at(30), NOW)).toBe('Due in 1 day');
    expect(dueLabel(at(100), NOW)).toBe('Due in 4 days');
    expect(dueLabel(null, NOW)).toBeNull();
  });

  it('joins an item to one of the user reports by its link', () => {
    const report = { id: 'SYN-R-1', reportNumber: 'IR-26-00001' } as ReportRow;
    expect(reportOf(item('x', 'today', 1, '/app/intake/reports/SYN-R-1'), [report])).toBe(report);
    expect(reportOf(item('x', 'today', 1, '/app/intake/reports/SYN-R-2'), [report])).toBeNull();
    expect(reportOf(item('x', 'today', 1, '/app/work/approvals'), [report])).toBeNull();
  });
});

describe('rail figures', () => {
  it('splits the open work into overdue, due within two days and on track', () => {
    expect(workload(QUEUE, NOW)).toEqual({ overdue: 2, dueSoon: 2, onTrack: 2, total: 6 });
    expect(workload(null, NOW)).toEqual({ overdue: 0, dueSoon: 0, onTrack: 0, total: 0 });
    expect(percent(2, 6)).toBe(33);
    expect(percent(0, 0)).toBe(0);
  });

  it('counts the open work due on each weekday of a week', () => {
    expect(weekStart('2026-11-04')).toBe('2026-11-02');
    expect(weekStart('2026-11-08')).toBe('2026-11-02');
    expect(weekStart('2026-11-04', 1)).toBe('2026-11-09');
    expect(weekStart('2026-11-04', -1)).toBe('2026-10-26');
    const week = weekAtGlance(QUEUE, '2026-11-02', '2026-11-04', day);
    expect(week.map((d) => [d.date, d.count, d.today])).toEqual([
      ['2026-11-02', 1, false],
      ['2026-11-03', 0, false],
      ['2026-11-04', 2, true],
      ['2026-11-05', 1, false],
      ['2026-11-06', 0, false],
    ]);
  });
});
