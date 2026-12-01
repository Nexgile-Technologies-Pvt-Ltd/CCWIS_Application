import { describe, expect, it } from 'vitest';
import { sortNotices, subsidyNotices } from './subsidy-notices.js';

const agreement = {
  id: 'SYN-A1',
  caseId: 'SYN-C1',
  childPersonId: 'SYN-P1',
  program: 'adoption' as const,
  status: 'approved',
  endOn: '2032-09-14',
  extendedTo: null,
};
const base = { today: '2026-11-12', days: 30, agreement, periods: [], nextReviewOn: null, suspensions: [] };
const period = (beginOn: string, endOn: string, status = 'approved') => ({
  beginOn,
  endOn,
  approvedEndOn: status === 'approved' ? endOn : null,
  status,
});

describe('subsidy notices (increment 284, GAP2-2, ADP4-35)', () => {
  it('has nothing to say about an agreement far from its dates', () => {
    expect(
      subsidyNotices({ ...base, periods: [period('2026-11-01', '2027-10-31')], nextReviewOn: '2027-11-01' }),
    ).toEqual([]);
  });

  it('notes the current rate period ending within the window, unless the next one is under way', () => {
    const ending = [period('2025-12-10', '2026-12-09')];
    expect(subsidyNotices({ ...base, periods: ending }).map((n) => [n.kind, n.on])).toEqual([
      ['rate-ending', '2026-12-09'],
    ]);
    expect(
      subsidyNotices({ ...base, periods: [...ending, period('2026-12-10', '2027-12-09', 'review')] }),
    ).toEqual([]);
  });

  it('flags a rate that lapsed while the agreement runs', () => {
    const [n] = subsidyNotices({ ...base, periods: [period('2025-10-01', '2026-09-30')] });
    expect(n).toMatchObject({ kind: 'rate-lapsed', on: '2026-09-30', overdue: true });
  });

  it('notes the agreement end (renewal deadline) and an extension moves it', () => {
    const near = { ...agreement, endOn: '2026-12-01' };
    expect(subsidyNotices({ ...base, agreement: near }).map((n) => n.kind)).toEqual(['agreement-ending']);
    expect(subsidyNotices({ ...base, agreement: { ...near, extendedTo: '2029-11-30' } })).toEqual([]);
  });

  it('notes the annual review due within the window or overdue', () => {
    expect(subsidyNotices({ ...base, nextReviewOn: '2026-12-01' })[0]).toMatchObject({
      kind: 'review-due',
      overdue: false,
    });
    expect(subsidyNotices({ ...base, nextReviewOn: '2026-10-01' })[0]).toMatchObject({ overdue: true });
    expect(subsidyNotices({ ...base, days: 90, nextReviewOn: '2027-01-20' })).toHaveLength(1);
  });

  it('lists suspensions not yet decided, also on an agreement still waiting for approval', () => {
    const suspensions = [
      { id: 'SYN-S1', fromOn: '2026-11-01', status: 'review' },
      { id: 'SYN-S2', fromOn: '2026-10-01', status: 'incomplete' },
      { id: 'SYN-S3', fromOn: '2026-09-01', status: 'approved' },
    ];
    const out = subsidyNotices({ ...base, agreement: { ...agreement, status: 'review' }, suspensions });
    expect(out.map((n) => [n.kind, n.suspensionId])).toEqual([
      ['suspension-waiting', 'SYN-S1'],
      ['suspension-draft', 'SYN-S2'],
    ]);
  });

  it('sorts overdue notices first, then by date', () => {
    const sorted = sortNotices([
      { on: '2026-12-01', overdue: false },
      { on: '2026-11-20', overdue: false },
      { on: '2026-10-01', overdue: true },
    ]);
    expect(sorted.map((n) => n.on)).toEqual(['2026-10-01', '2026-11-20', '2026-12-01']);
  });
});
