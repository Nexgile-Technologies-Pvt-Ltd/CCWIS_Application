import { describe, expect, it } from 'vitest';
import { icpcAlerts, icpcByStatus, icpcKpis, icpcRecent } from './icpc-glance';
import type { IcpcRequestView } from './icpc-types';

/** Increment 258 (look kit): the ICPC requests page figures and rail. Synthetic data only. */
const req = (id: string, status: string, extra: Partial<IcpcRequestView> = {}): IcpcRequestView => ({
  id,
  version: 1,
  caseId: 'SYN-CASE-1',
  childPersonId: 'SYN-P-1',
  batchId: 'SYN-B-1',
  requestNumber: `SYN-ICPC-${id}`,
  receivingState: 'WI',
  placementType: 'relative',
  resourceName: 'SYN Resource',
  resourceAddress: null,
  status,
  sentAt: null,
  sendCount: 0,
  decisionOn: null,
  decisionNote: null,
  communications: [],
  closedOn: null,
  closeReason: null,
  reopenCount: 0,
  documents: [],
  priority: false,
  priorityReason: null,
  priorityOrderOn: null,
  ...extra,
});

const rows = [
  req('1', 'under-review', { priority: true }),
  req('2', 'under-review'),
  req('3', 'sent', {
    sentAt: '2026-10-09T12:00:00Z',
    communications: [{ at: '2026-10-10T12:00:00Z', by: 'SYN', direction: 'received', note: 'SYN note' }],
  }),
  req('4', 'approved', { priority: true }),
  req('5', 'closed', { priority: true }),
];

describe('ICPC page figures (increment 258)', () => {
  it('counts the KPI tiles from the loaded requests', () => {
    expect(Object.fromEntries(icpcKpis(rows).map((t) => [t.key, t.value]))).toEqual({
      review: 2,
      sent: 1,
      priority: 2,
      decided: 1,
    });
  });

  it('leaves statuses with no request out of the donut', () => {
    expect(icpcByStatus(rows).map((s) => [s.key, s.count])).toEqual([
      ['under-review', 2],
      ['sent', 1],
      ['approved', 1],
      ['closed', 1],
    ]);
    expect(icpcByStatus([])).toEqual([]);
  });

  it('raises an alert only when there is something to act on', () => {
    const alerts = icpcAlerts(rows);
    expect(alerts.map((a) => a.key)).toEqual(['review', 'priority']);
    expect(alerts[0]!.detail).toBe('2 requests to approve for sending or return.');
    expect(alerts[1]).toMatchObject({ link: '/app/icpc', fragment: 'ir-1' });
    expect(icpcAlerts([req('9', 'sent')])).toEqual([]);
  });

  it('lists sends and communications newest first', () => {
    const recent = icpcRecent(
      rows,
      (d) => d.slice(0, 10),
      (s) => `State ${s}`,
    );
    expect(recent.map((r) => r.detail)).toEqual([
      'Message from State WI • 2026-10-10',
      'Sent to State WI • 2026-10-09',
    ]);
  });
});
