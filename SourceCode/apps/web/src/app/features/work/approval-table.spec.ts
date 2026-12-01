// approval-table.ts imports the design system's Angular barrel: load the JIT compiler first.
import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import type { ApprovalRow, TeamWorkload, WorkerLoad } from '../../core/api/ccwis-api';
import { inInboxTab } from './approval-columns';
import { nextSort, sortApprovals, tableRow, waitsFor } from './approval-table';
import { overviewTiles } from './workload-columns';
import { activeCases, standardBar } from './workload-labels';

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
  event: 'Assessment review',
  submittedByName: 'SYN Case Worker',
  ...over,
});

describe('the approval queue table (mockups 2026-11-06)', () => {
  it('shows the case, what it is, the due pill, who it waits for and the decision names', () => {
    const r = tableRow(row({ dueAt: at(-30), within: { hours: 24, reason: '', by: at(-1) } }), NOW);
    expect(r.id).toEqual({
      label: 'CPS-26-00001',
      link: '/app/investigation/cases/SYN-case',
      name: 'Safety assessment · CPS-26-00001',
    });
    expect(r.type).toBe('Safety assessment');
    expect(r.detail).toBe('Assessment review • Result: unsafe');
    expect(r.due).toEqual({ label: '1 d overdue', tone: 'error' });
    expect(r.fast).toEqual({ label: '24 hour approval', tone: 'danger' });
    expect(r.decide).toEqual({
      label: 'Approve',
      name: 'Approve Safety assessment · CPS-26-00001',
      disabled: false,
    });
    expect(r.ret?.name).toBe('Return Safety assessment · CPS-26-00001');
  });

  it('keeps your own submission disabled with no other decision, and screening without Return', () => {
    const own = tableRow(row({ ownSubmission: true, dueAt: null }), NOW);
    expect(own.decide.disabled).toBe(true);
    expect(own.ret).toBeNull();
    expect(own.due).toEqual({ label: 'No due time', tone: 'neutral' });
    expect(tableRow(row({ kind: 'intake.screening' }), NOW).ret).toBeNull();
  });

  it('says who a decision waits for', () => {
    expect(waitsFor(row({ ownSubmission: true }))).toBe('Your submission');
    expect(waitsFor(row({ assignedToMe: true }))).toBe('Assigned to you');
    expect(waitsFor(row({ assignedToName: 'SYN Supervisor' }))).toBe('Assigned to SYN Supervisor');
    expect(waitsFor(row())).toBe('Any supervisor');
  });

  it('sorts by a header ascending, descending, then back to the queue order', () => {
    const rows = [
      row({ id: '1', title: 'Risk · CPS-26-00002' }),
      row({ id: '2', title: 'Case plan · SVC-1' }),
    ];
    expect(nextSort(null, 'type')).toEqual({ key: 'type', dir: 1 });
    expect(nextSort({ key: 'type', dir: 1 }, 'type')).toEqual({ key: 'type', dir: -1 });
    expect(nextSort({ key: 'type', dir: -1 }, 'type')).toBeNull();
    expect(sortApprovals(rows, { key: 'type', dir: 1 }).map((r) => r.id)).toEqual(['2', '1']);
    expect(sortApprovals(rows, null)).toBe(rows);
  });

  it('puts removal decisions on the Removal tab as well as Cases', () => {
    const removal = row({ kind: 'casework.removal', group: 'case' });
    expect(inInboxTab('removal', removal)).toBe(true);
    expect(inInboxTab('case', removal)).toBe(true);
    expect(inInboxTab('removal', row())).toBe(false);
    expect(inInboxTab('all', row())).toBe(true);
  });
});

const worker = (over: Partial<WorkerLoad>): WorkerLoad => ({
  userId: 'syn-user-1',
  displayName: 'SYN Worker',
  roles: [],
  unit: null,
  counts: {},
  bySubKind: {},
  openItems: 0,
  overdue: 0,
  dueSoon: 0,
  pendingApprovals: 0,
  score: 0,
  standard: null,
  percentOfStandard: null,
  status: 'no-standard',
  statusLabel: 'No standard set',
  ...over,
});

describe('My Team (mockups 2026-11-06)', () => {
  it('counts active cases as CPS and service cases', () => {
    expect(activeCases(worker({ counts: { investigation: 2, 'service-case': 1, intake: 4 } }))).toBe(3);
  });

  it('draws the caseload bar only with a standard, capped at full width', () => {
    expect(standardBar(worker({}))).toBeNull();
    expect(standardBar(worker({ percentOfStandard: 130, status: 'over' }))).toEqual({
      width: 100,
      tone: 'warning',
    });
  });

  it('names the due-soon tile by the agency window', () => {
    const view: TeamWorkload = {
      unitId: null,
      units: [],
      dueSoonDays: 3,
      workers: [worker({ counts: { investigation: 1 }, overdue: 2, dueSoon: 1 })],
    };
    expect(overviewTiles(view).map((t) => [t.label, t.value])).toEqual([
      ['Team members', 1],
      ['Active cases', 1],
      ['Due in 3 days', 1],
      ['Overdue', 2],
    ]);
  });
});
