// approval-queue.ts imports the design system's Angular barrel: load the JIT compiler first.
import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import type { ApprovalRow } from '../../core/api/ccwis-api';
import {
  approvalKpis,
  isQueueTab,
  kindChips,
  kindSlices,
  overdueAlerts,
  queueGroups,
  queueOrder,
  queueRow,
  recentDecisions,
  searchApprovals,
} from './approval-queue';
import { itemSlices, standardPill, teamSlices } from './workload-labels';

const NOW = Date.parse('2026-11-05T15:00:00Z');
const at = (h: number) => new Date(NOW + h * 3_600_000).toISOString();
const row = (over: Partial<ApprovalRow> = {}): ApprovalRow => ({
  id: 'SYN-a',
  version: 0,
  kind: 'investigation.assessment',
  title: 'Safety assessment · CPS-26-00001',
  summary: 'Result: unsafe',
  submittedAt: at(-10),
  dueAt: at(5),
  ownSubmission: false,
  link: '/app/investigation/cases/SYN-case',
  group: 'assessment',
  ...over,
});

describe('the approval work queue (increment 257)', () => {
  it('is the All, Removal and Other tabs; Cases, Assessments, Finance and the history keep the grid', () => {
    expect(['all', 'removal', 'other'].every((t) => isQueueTab(t as 'all'))).toBe(true);
    expect(['case', 'assessment', 'finance', 'history'].some((t) => isQueueTab(t as 'all'))).toBe(false);
  });

  it('groups by due time (no due time is coming up) and sorts the oldest due first', () => {
    const late = row({ id: 'late', dueAt: at(-2) });
    const soon = row({ id: 'soon', dueAt: at(3) });
    const none = row({ id: 'none', dueAt: null });
    const [overdue, coming] = queueGroups(() => NOW);
    expect([late, soon, none].map((r) => overdue!.match(r))).toEqual([true, false, false]);
    expect([late, soon, none].map((r) => coming!.match(r))).toEqual([false, true, true]);
    expect(queueOrder([none, soon, late]).map((r) => r.id)).toEqual(['late', 'soon', 'none']);
  });

  it('keeps the grid action names on the row buttons', () => {
    const v = queueRow(row(), NOW);
    expect(v.id).toEqual({
      label: 'CPS-26-00001',
      link: '/app/investigation/cases/SYN-case',
      name: 'Safety assessment · CPS-26-00001',
    });
    expect(v.title).toBe('Safety assessment');
    expect(v.actions?.map((a) => a.name)).toEqual([
      'Approve Safety assessment · CPS-26-00001',
      'Return Safety assessment · CPS-26-00001',
    ]);
    const screening = queueRow(
      row({ kind: 'intake.screening', title: 'Screening decision · IR-26-00002' }),
      NOW,
    );
    expect(screening.actions?.map((a) => [a.name, a.disabled])).toEqual([
      ['Decide Screening decision · IR-26-00002', false],
      ['Return Screening decision · IR-26-00002', true],
    ]);
    const placement = queueRow(
      row({ subjectType: 'casework.placement', title: 'Placement · SVC-26-00003' }),
      NOW,
    );
    expect(placement.actions?.[0]?.name).toBe('Review Placement · SVC-26-00003');
    const own = queueRow(row({ ownSubmission: true }), NOW);
    expect(own.actions?.map((a) => [a.name, a.disabled])).toEqual([
      ['Your submission: Safety assessment · CPS-26-00001', true],
      ['Return Safety assessment · CPS-26-00001', true],
    ]);
    expect(queueRow(row({ link: '' }), NOW).id).toBeUndefined();
  });

  it('draws status, 24-hour and due pills in words', () => {
    const v = queueRow(
      row({ assignedToMe: true, dueAt: at(-3), within: { hours: 24, reason: 'Unsafe', by: at(-1) } }),
      NOW,
    );
    expect(v.pills).toEqual([
      { label: 'Assigned to you', tone: 'info' },
      { label: '24 hour approval', tone: 'danger' },
      { label: '3 h overdue', tone: 'error' },
    ]);
    expect(queueRow(row({ ownSubmission: true, dueAt: null }), NOW).pills).toEqual([
      { label: 'Your submission', tone: 'neutral' },
      { label: 'No due time', tone: 'neutral' },
    ]);
  });

  it('searches every word the row shows, in any case', () => {
    const rows = [
      row({ id: '1' }),
      row({ id: '2', title: 'Case plan · SVC-26-00009', summary: 'SYN left a day early' }),
    ];
    expect(searchApprovals(rows, 'cps-26-00001').map((r) => r.id)).toEqual(['1']);
    expect(searchApprovals(rows, 'left a day early').map((r) => r.id)).toEqual(['2']);
    expect(searchApprovals(rows, '  ')).toHaveLength(2);
  });

  it('counts the KPI tiles per group (Finance and Other only with items), overdue, mine and own', () => {
    const rows = [
      row({ id: '1', group: 'case', dueAt: at(-1), assignedToMe: true }),
      row({ id: '2', group: 'case', ownSubmission: true }),
      row({ id: '3', group: 'finance', kind: 'finance.purchase-authorization' }),
    ];
    expect(approvalKpis(rows, NOW).map((t) => [t.key, t.value])).toEqual([
      ['case', 2],
      ['assessment', 0],
      ['finance', 1],
      ['overdue', 1],
      ['me', 1],
      ['own', 1],
    ]);
  });

  it('alerts per group with overdue decisions, naming no item', () => {
    const rows = [
      row({ id: '1', group: 'case', dueAt: at(-1) }),
      row({ id: '2', group: 'case', dueAt: at(-5) }),
    ];
    expect(overdueAlerts(rows, NOW)).toEqual([
      { key: 'case', title: 'Overdue: case decisions', detail: '2 decisions are past the due time.' },
    ]);
    expect(overdueAlerts([row()], NOW)).toEqual([]);
  });

  it('slices and chips by kind, largest first', () => {
    const rows = [row({ id: '1' }), row({ id: '2' }), row({ id: '3', kind: 'investigation.completion' })];
    expect(kindSlices(rows).map((s) => [s.label, s.count])).toEqual([
      ['Assessment approval', 2],
      ['Case completion', 1],
    ]);
    expect(kindChips(rows).map((c) => [c.key, c.count])).toEqual([
      ['all', 3],
      ['Assessment approval', 2],
      ['Case completion', 1],
    ]);
  });

  it('lists the three decisions made last, in the kind word', () => {
    const decided = (id: string, h: number, status = 'approved') =>
      row({ id, status, decidedAt: at(h), decidedByName: 'SYN Supervisor One' });
    const items = recentDecisions([
      decided('a', -9),
      decided('b', -1, 'returned'),
      decided('c', -5),
      decided('d', -7),
    ]);
    expect(items.map((i) => i.key)).toEqual(['b', 'c', 'd']);
    expect(items[0]?.detail).toMatch(/^Returned · by SYN Supervisor One · /);
  });
});

describe('the workload donut and pills (increment 257)', () => {
  it('sums the team by type and leaves out empty types', () => {
    const slices = teamSlices([
      { counts: { investigation: 2, placement: 1 } },
      { counts: { investigation: 1 } },
    ]);
    expect(slices.map((s) => [s.label, s.count])).toEqual([
      ['CPS cases', 3],
      ['Children in out-of-home care', 1],
    ]);
    expect(
      itemSlices([{ kind: 'service-case' }, { kind: 'service-case' }]).map((s) => [s.label, s.count]),
    ).toEqual([['Service case', 2]]);
  });

  it('tones the caseload status', () => {
    expect(['over', 'within', 'no-standard'].map((status) => standardPill({ status } as never))).toEqual([
      'warning',
      'success',
      'neutral',
    ]);
  });
});
