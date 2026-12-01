import { describe, expect, it } from 'vitest';
import type { CaseRow, ServiceCaseRow, WorkerLoad } from '../../core/api/ccwis-api';
import { caseloadFigures, loadText, teamFigures } from './home-figures';

const NOW = Date.parse('2026-11-03T15:00:00Z');
const cps = (over: Partial<CaseRow>): CaseRow => ({
  id: 'SYN-c',
  caseNumber: 'CPS-26-00001',
  pathway: 'ir',
  caseLabel: 'Investigation',
  status: 'open',
  disposition: null,
  worker: 'SYN Worker',
  supervisor: 'SYN Supervisor',
  startedAt: '2026-10-20T15:00:00Z',
  focus: 'SYN child',
  nextDue: null,
  ...over,
});
const svc = (over: Partial<ServiceCaseRow>): ServiceCaseRow => ({
  id: 'SYN-s',
  caseNumber: 'SVC-26-00001',
  status: 'open',
  programArea: 'in-home',
  worker: 'SYN Worker',
  supervisor: 'SYN Supervisor',
  openedAt: '2026-10-20T15:00:00Z',
  focus: 'SYN child',
  nextDue: null,
  ...over,
});
const load = (over: Partial<WorkerLoad>): WorkerLoad => ({
  userId: 'SYN-u',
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

describe('caseload figures (increment 197)', () => {
  it('counts open IR, AR and service cases, overdue next steps and cases not yet accepted', () => {
    const f = caseloadFigures(
      [
        cps({ nextDue: { label: 'SYN contact', dueAt: '2026-11-02T15:00:00Z' } }),
        cps({ pathway: 'ar', status: 'assigned' }),
        cps({ status: 'completed', nextDue: { label: 'SYN old', dueAt: '2026-10-01T15:00:00Z' } }),
        cps({ pathway: 'roh' }),
      ],
      [
        svc({ nextDue: { label: 'SYN plan', dueAt: '2026-11-01T15:00:00Z' } }),
        svc({ status: 'closed' }),
        svc({ nextDue: { label: 'SYN visit', dueAt: '2026-11-09T15:00:00Z' } }),
      ],
      NOW,
    );
    expect(f).toEqual({ ir: 2, ar: 1, service: 2, nextStepOverdue: 2, notAccepted: 1 });
  });

  it('is all zero without cases', () => {
    expect(caseloadFigures([], [], NOW)).toEqual({
      ir: 0,
      ar: 0,
      service: 0,
      nextStepOverdue: 0,
      notAccepted: 0,
    });
  });
});

describe('team figures (increment 197)', () => {
  it('sums the team and lists the busiest by share of the standard', () => {
    const f = teamFigures(
      [
        load({
          userId: 'a',
          displayName: 'SYN A',
          openItems: 3,
          score: 3,
          percentOfStandard: 30,
          status: 'within',
        }),
        load({
          userId: 'b',
          displayName: 'SYN B',
          openItems: 5,
          overdue: 2,
          dueSoon: 1,
          score: 4.5,
          percentOfStandard: 113,
          status: 'over',
        }),
        load({ userId: 'c', displayName: 'SYN C', openItems: 1, score: 1, dueSoon: 2 }),
      ],
      2,
    );
    expect(f.people).toBe(3);
    expect(f.overStandard).toBe(1);
    expect(f.overdue).toBe(2);
    expect(f.dueSoon).toBe(3);
    expect(f.openItems).toBe(9);
    expect(f.busiest).toEqual([
      { userId: 'b', name: 'SYN B', load: '113% of standard', overdue: 2 },
      { userId: 'a', name: 'SYN A', load: '30% of standard', overdue: 0 },
    ]);
  });

  it('says the open items when no standard is set', () => {
    expect(loadText(load({ openItems: 1 }))).toBe('1 open item');
    expect(loadText(load({ openItems: 4 }))).toBe('4 open items');
  });
});
