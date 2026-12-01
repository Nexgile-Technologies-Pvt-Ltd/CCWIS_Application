import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import type { ApprovalRow, CaseRow, QueueItem, QueueView } from '../../core/api/ccwis-api';
import { NEXT_UP_GROUPS, nextUpChips, nextUpItems, nextUpView, sortByDue } from './next-up';
import { NO_EXTRAS, type RoleExtras } from './role-extras';
import { homeRole } from './role-profile';
import { roleAlerts, roleRecent } from './role-rail';
import { roleDrillRows } from './role-drill';
import { type RoleData, roleTiles } from './role-tiles';

/** Increment 252: the role Workspaces' figures, from synthetic data only. */
const NOW = Date.parse('2026-11-05T15:00:00Z');
const at = (h: number) => new Date(NOW + h * 3_600_000).toISOString();
const item = (id: string, group: QueueItem['group'], h: number | null, kind = 'timer'): QueueItem =>
  ({
    id,
    group,
    kind,
    title: `SYN task ${id}`,
    detail: '',
    dueAt: h === null ? null : at(h),
    link: '/app/home',
  }) as QueueItem;
const QUEUE = {
  groups: {
    overdue: [item('o1', 'overdue', -30)],
    today: [item('t1', 'today', 2)],
    new: [item('n1', 'new', null, 'approval')],
    upcoming: [item('u1', 'upcoming', 72)],
    done: [item('d1', 'done', -5)],
  },
  counts: { overdue: 1, today: 1, awaitingApproval: 1, mySubmissionsPending: 2 },
} as unknown as QueueView;
const cps = (over: Partial<CaseRow>): CaseRow =>
  ({
    id: 'SYN-c',
    caseNumber: 'CPS-26-00001',
    pathway: 'ir',
    caseLabel: 'Investigation',
    status: 'open',
    disposition: null,
    worker: 'SYN Worker',
    supervisor: 'SYN Supervisor',
    startedAt: at(-48),
    focus: 'SYN child',
    nextDue: null,
    ...over,
  }) as CaseRow;
const data = (over: Partial<RoleData>, extras: Partial<RoleExtras> = {}): RoleData => ({
  role: 'other',
  decides: false,
  queue: QUEUE,
  approvals: null,
  canScreen: false,
  pendingReports: [],
  cases: [],
  serviceCases: [],
  serviceFailed: false,
  iveSupervisor: false,
  fiscalSupervisor: false,
  ...over,
  extras: { ...NO_EXTRAS, ...extras },
});
const keys = (d: RoleData) => roleTiles(d).map((t) => `${t.key}=${t.value}`);

describe('homeRole', () => {
  const can =
    (...granted: string[]) =>
    (k: string) =>
      granted.includes(k);
  it('picks the widest oversight first', () => {
    expect(homeRole(can('workflow.approval.decide', 'casework.case.assign', 'investigation.case.use'))).toBe(
      'supervisor',
    );
    expect(homeRole(can('workflow.approval.decide', 'workflow.workload.read'))).toBe('director');
    expect(homeRole(can('investigation.case.use'))).toBe('caseworker');
    expect(homeRole(can('casework.case.use'))).toBe('service');
    expect(homeRole(can('eligibility.ive.read'))).toBe('ive');
    expect(homeRole(can('workflow.approval.decide', 'finance.payment.read'))).toBe('finance');
    expect(homeRole(can('reporting.qa-review.use', 'casework.case.read'))).toBe('qa');
    expect(homeRole(can('workflow.approval.decide', 'icpc.request.approve'))).toBe('state');
    expect(homeRole(can('appeal.case.use', 'investigation.case.read'))).toBe('appeal');
    expect(homeRole(can('platform.session.read'))).toBe('other');
  });
});

describe('roleTiles', () => {
  it('gives every role the queue tiles and the right third tile', () => {
    expect(keys(data({}))).toEqual(['overdue=1', 'today=1', 'submitted=2']);
    expect(keys(data({ decides: true }))).toEqual(['overdue=1', 'today=1']);
    const approvals = [{ ownSubmission: false }, { ownSubmission: true }] as ApprovalRow[];
    expect(keys(data({ decides: true, approvals }))).toEqual(['overdue=1', 'today=1', 'approvals=1']);
  });
  it('adds the role figure only when its list was read', () => {
    expect(keys(data({ role: 'ive' }))).toHaveLength(3);
    const ive = [{ status: 'in-progress' }, { status: 'approved' }, { status: 'returned' }];
    expect(keys(data({ role: 'ive' }, { iveMine: ive as never }))[3]).toBe('ive-mine=2');
    expect(keys(data({ role: 'ive', iveSupervisor: true }, { iveUnassigned: [{}] as never }))[3]).toBe(
      'ive-unassigned=1',
    );
    const runs = [{ status: 'submitted' }, { status: 'draft' }];
    expect(keys(data({ role: 'finance', fiscalSupervisor: true }, { runs: runs as never }))[3]).toBe(
      'runs-approve=1',
    );
    expect(keys(data({ role: 'finance' }, { validations: [{ status: 'exception' }] as never }))[3]).toBe(
      'exceptions=1',
    );
    expect(
      keys(data({ role: 'director' }, { workers: [{ status: 'over' }, { status: 'within' }] as never }))[3],
    ).toBe('team=1');
    expect(
      keys(data({ role: 'qa' }, { qaMine: [{ status: 'assigned' }, { status: 'approved' }] as never }))[3],
    ).toBe('qa-mine=1');
    expect(keys(data({ role: 'state' }, { icpc: [{ status: 'under-review' }] as never }))[3]).toBe(
      'icpc-review=1',
    );
    expect(keys(data({ role: 'appeal' }, { appeals: [cps({ status: 'appeal' })] }))[3]).toBe('appeals=1');
    expect(keys(data({ role: 'caseworker', cases: [cps({})] }))[3]).toBe('cases=1');
  });
});

describe('roleAlerts and roleRecent', () => {
  it('raises only alerts with a count, overdue work last', () => {
    const d = data({
      role: 'caseworker',
      cases: [cps({ status: 'assigned', nextDue: { label: 'x', dueAt: at(-1) } })],
    });
    expect(roleAlerts(d, NOW).map((a) => a.key)).toEqual(['next-step', 'to-accept', 'overdue']);
    expect(roleAlerts(data({ role: 'qa' }), NOW).map((a) => a.key)).toEqual(['overdue']);
  });
  it('lists recent items from the role data, or the completed queue items', () => {
    expect(roleRecent(data({}))?.items.map((i) => i.key)).toEqual(['d1']);
    expect(roleRecent(data({ role: 'finance' }))).toBeNull();
    expect(roleRecent(data({ role: 'supervisor' }))).toBeNull();
    const two = [cps({ id: 'a', startedAt: at(-90) }), cps({ id: 'b', startedAt: at(-2) })];
    expect(roleRecent(data({ role: 'caseworker', cases: two }))?.items.map((i) => i.key)).toEqual(['b', 'a']);
  });
  it('drills into the same rows the tile counted', () => {
    const d = data(
      { role: 'qa' },
      { qaMine: [{ status: 'assigned', id: 'r1', caseNumber: 'SVC-1' }] as never },
    );
    expect(roleDrillRows('qa-mine', d).map((r) => r.item)).toEqual(['SVC-1']);
  });
});

describe('Next up', () => {
  it('counts the chips over the queue groups', () => {
    expect(nextUpChips(QUEUE).map((c) => `${c.key}=${c.count}`)).toEqual([
      'all=4',
      'overdue=1',
      'today=1',
      'new=1',
      'upcoming=1',
      'done=1',
    ]);
    expect(nextUpItems(QUEUE, 'done').map((i) => i.id)).toEqual(['d1']);
  });
  it('sorts overdue first, then by due date, no date last, and groups Overdue / Coming up', () => {
    const rows = sortByDue(nextUpItems(QUEUE, 'all'));
    expect(rows.map((i) => i.id)).toEqual(['o1', 't1', 'u1', 'n1']);
    const [overdue, coming] = NEXT_UP_GROUPS;
    expect(rows.filter(overdue!.match).map((i) => i.id)).toEqual(['o1']);
    expect(rows.filter(coming!.match)).toHaveLength(3);
  });
  it('reads a row with its due pill and action', () => {
    const o = nextUpView(QUEUE.groups.overdue[0]!, NOW);
    expect(o.pills).toEqual([{ label: '1 day overdue', tone: 'danger' }]);
    expect(o.open).toMatchObject({ label: 'Open', name: 'SYN task o1' });
    expect(nextUpView(QUEUE.groups.new[0]!, NOW).open?.label).toBe('Review');
    expect(nextUpView(QUEUE.groups.done[0]!, NOW).pills[0]?.label).toBe('Done');
  });
});
