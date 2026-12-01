import { describe, expect, it } from 'vitest';
import type { Tone } from '@ccwis/design/angular';
import {
  dueGroups,
  fileListAlerts,
  fileQueueView,
  fileRecent,
  filesToSend,
  type FileRow,
  qaAlerts,
  qaRecent,
  statusSlices,
} from './reporting-look';

/** Increment 260: the reporting rails and queue, from the lists already loaded. Synthetic data. */
const NOW = Date.parse('2026-11-05T15:00:00Z');
const LABELS = new Map<string, { label: string; tone: Tone }>([
  ['generated', { label: 'Generated', tone: 'info' }],
  ['returned', { label: 'Returned', tone: 'warning' }],
]);
const of = (s: string): { label: string; tone: Tone } => LABELS.get(s) ?? { label: s, tone: 'neutral' };
const file = (id: string, over: Partial<FileRow> = {}): FileRow => ({
  id,
  periodStart: '2026-04-01',
  periodEnd: '2026-09-30',
  status: 'generated',
  meetsStandard: true,
  createdAt: '2026-10-01T10:00:00Z',
  ...over,
});

describe('federal file lists (increment 260)', () => {
  const files = [
    file('syn-f1', {
      status: 'returned',
      meetsStandard: false,
      dueOn: '2026-11-01',
      createdAt: '2026-10-03T00:00:00Z',
    }),
    file('syn-f2', { dueOn: '2026-11-14', createdAt: '2026-10-05T00:00:00Z' }),
    file('syn-f3', { status: 'approved', meetsStandard: false, dueOn: '2026-05-15' }),
  ];

  it('counts files by status for the donut, with the status words and tone', () => {
    expect(statusSlices(files, (f) => f.status, of)).toEqual([
      { key: 'approved', label: 'approved', count: 1, tone: 'neutral' },
      { key: 'generated', label: 'Generated', count: 1, tone: 'info' },
      { key: 'returned', label: 'Returned', count: 1, tone: 'warning' },
    ]);
  });

  it('alerts on late, returned and below-standard files still to send, each opening the first', () => {
    const alerts = fileListAlerts(files, '/app/reporting/nytd', NOW, { title: 'Below the standards' });
    expect(alerts.map((a) => [a.key, a.detail, a.link])).toEqual([
      ['late', '1 file not approved by the due date.', ['/app/reporting/nytd', 'syn-f1']],
      ['returned', '1 file to correct and send again.', ['/app/reporting/nytd', 'syn-f1']],
      ['below', '1 file to correct before sending.', ['/app/reporting/nytd', 'syn-f1']],
    ]);
    expect(fileListAlerts([], '/x', NOW, { title: 'x' })).toEqual([]);
  });

  it('lists the files generated last, newest first', () => {
    expect(fileRecent(files, '/app/reporting/afcars', of).map((r) => r.key)).toEqual([
      'syn-f2',
      'syn-f1',
      'syn-f3',
    ]);
  });

  it('queues the files still to send by due date, Overdue then Coming up', () => {
    const rows = filesToSend(files);
    expect(rows.map((f) => f.id)).toEqual(['syn-f1', 'syn-f2']);
    const [overdue, coming] = dueGroups(NOW);
    expect(rows.filter(overdue!.match).map((f) => f.id)).toEqual(['syn-f1']);
    expect(rows.filter(coming!.match).map((f) => f.id)).toEqual(['syn-f2']);
    const view = fileQueueView('/app/reporting/nytd', of, NOW)(rows[0]!);
    expect(view.pills).toEqual([
      { label: 'Returned', tone: 'warning' },
      { label: '3 days overdue', tone: 'danger' },
    ]);
    expect(view.open?.link).toEqual(['/app/reporting/nytd', 'syn-f1']);
  });
});

describe('QA reviews (increment 260)', () => {
  const mine = [
    {
      id: 'syn-r1',
      caseNumber: 'SVC-26-00101',
      cycleName: 'SYN cycle',
      status: 'returned',
      assignedAt: '2026-10-02T00:00:00Z',
    },
    {
      id: 'syn-r2',
      caseNumber: 'SVC-26-00102',
      cycleName: 'SYN cycle',
      status: 'assigned',
      assignedAt: '2026-10-04T00:00:00Z',
    },
    {
      id: 'syn-r3',
      caseNumber: 'SVC-26-00103',
      cycleName: 'SYN cycle',
      status: 'approved',
      assignedAt: null,
    },
  ];

  it('alerts on reviews returned and reviews to complete', () => {
    expect(qaAlerts(mine).map((a) => [a.key, a.link])).toEqual([
      ['returned', ['/app/reporting/qa/reviews', 'syn-r1']],
      ['todo', ['/app/reporting/qa/reviews', 'syn-r2']],
    ]);
    expect(qaAlerts([])).toEqual([]);
  });

  it('lists my reviews assigned last', () => {
    expect(qaRecent(mine, of).map((r) => r.title)).toEqual(['SVC-26-00102', 'SVC-26-00101']);
  });
});
