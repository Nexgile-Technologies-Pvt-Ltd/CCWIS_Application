import { describe, expect, it } from 'vitest';
import type { CaseRow, ServiceCaseRow } from '../../core/api/ccwis-api';
import { assignRows, inboxTabs } from './assign-case-rows';

const svc = (id: string, status: string, extra: Partial<ServiceCaseRow> = {}): ServiceCaseRow => ({
  id,
  caseNumber: `SVC-${id}`,
  status,
  programArea: 'in-home',
  worker: '',
  supervisor: 'SYN Supervisor',
  openedAt: '2026-11-01T12:00:00Z',
  focus: 'SYN Ava R.',
  nextDue: null,
  caseType: 'in-home',
  caseLabel: 'In-home services case',
  ...extra,
});
const cps = (id: string, status: string, worker = 'SYN Worker'): CaseRow => ({
  id,
  caseNumber: `CPS-${id}`,
  pathway: 'ir',
  caseLabel: 'Investigation',
  status,
  disposition: null,
  worker,
  supervisor: 'SYN Supervisor',
  startedAt: '2026-11-01T12:00:00Z',
  focus: 'SYN Ben R.',
  nextDue: null,
});

describe('assignRows (increment 246, the assign inbox)', () => {
  it('puts each case in its inbox and sub-tab, and leaves cancelled and expunged ones out', () => {
    const rows = assignRows(
      [
        svc('1', 'to-be-assigned'),
        svc('2', 'open'),
        svc('3', 'closure-requested'),
        svc('4', 'closed'),
        svc('5', 'cancelled'),
        svc('6', 'to-be-assigned', { caseType: 'adoption', caseLabel: 'Adoption case' }),
      ],
      [
        cps('7', 'assigned', 'SYN Supervisor'),
        cps('8', 'assigned'),
        cps('9', 'open'),
        cps('10', 'appeal'),
        cps('11', 'completed'),
        cps('12', 'expunged'),
      ],
    );
    expect(rows.map((r) => [r.caseNumber, r.inbox, r.tab])).toEqual([
      ['SVC-1', 'service', 'to-be-assigned'],
      ['SVC-2', 'service', 'assigned'],
      ['SVC-3', 'service', 'assigned'],
      ['SVC-4', 'service', 'closed'],
      ['SVC-6', 'adoption', 'to-be-assigned'],
      ['CPS-7', 'case', 'to-be-assigned'],
      ['CPS-8', 'case', 'assigned'],
      ['CPS-9', 'case', 'assigned'],
      ['CPS-10', 'case', 'assigned'],
      ['CPS-11', 'case', 'closed'],
    ]);
  });

  it('fills head of household, type, program area and sub program area', () => {
    const [s, c] = assignRows(
      [svc('1', 'open', { headOfHousehold: 'SYN Dana R.', subProgramArea: 'family-preservation' })],
      [cps('2', 'open')],
    );
    expect(s).toMatchObject({
      kind: 'service',
      headOfHousehold: 'SYN Dana R.',
      type: 'In-home services case',
      programArea: { table: 'program-area', value: 'in-home' },
      subProgramArea: { table: 'sub-program-area', value: 'family-preservation' },
    });
    expect(c).toMatchObject({
      kind: 'investigation',
      link: '/app/investigation/cases/2',
      headOfHousehold: '—',
      type: 'Investigation',
      programArea: { value: 'CPS' },
      subProgramArea: { value: 'IR' },
    });
  });

  it('shows a tab only for a kind of case that exists for the user', () => {
    const service = assignRows([svc('1', 'open')], []);
    expect(inboxTabs(service, false).map((t) => t.key)).toEqual(['service']);
    expect(inboxTabs(service, true).map((t) => t.key)).toEqual(['case', 'service']);
    const adoption = assignRows([svc('2', 'closed', { caseType: 'adoption' })], []);
    expect(inboxTabs(adoption, true).map((t) => t.label)).toEqual([
      'Assign case',
      'Assign service case',
      'Assign adoption case',
    ]);
  });
});
