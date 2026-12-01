import type { receivable, receivableTransaction } from '@ccwis/db';
import { describe, expect, it } from 'vitest';
import { overpaymentRow } from './receivable-overpayments.js';

type Row = typeof receivable.$inferSelect;
type Entry = typeof receivableTransaction.$inferSelect;

const row = (over: Partial<Row> = {}) =>
  ({
    id: 'SYN-R1',
    receivableNumber: 'AR-26-00001',
    providerRefId: 'SYN-P1',
    clientPersonId: null,
    originalPaymentType: 'ancillary-payment',
    originalPaymentId: '0199c0aa-0000-7000-8000-000000000001',
    identifiedOn: '2026-10-01',
    originalCents: 5_000,
    balanceCents: 3_500,
    status: 'open',
    serviceFrom: null,
    serviceTo: null,
    collectionStatus: 'notice-1-sent',
    collectionStatusOn: null,
    reason: 'overpayment',
    note: '',
    createdAt: new Date('2026-10-01T12:00:00Z'),
    ...over,
  }) as Row;
const entry = (kind: string, status: string, amountCents: number) =>
  ({ receivableId: 'SYN-R1', kind, status, amountCents }) as Entry;

/** FIN-AR-15 (S1 r161): the overpayments collection history row. */
describe('overpaymentRow', () => {
  it('gives the original payment reference, the collected amount net of reversals and the statuses', () => {
    const r = overpaymentRow(
      row(),
      [
        entry('receipt', 'posted', 1_000),
        entry('offset', 'posted', 500),
        entry('reversal', 'posted', 200),
        entry('receipt', 'reversed', 9_999),
        entry('write-off', 'requested', 300),
      ],
      '2026-10-31',
    );
    expect(r).toMatchObject({
      originalPaymentRef: '0199C0AA',
      overpaymentCents: 5_000,
      collectedCents: 1_300,
      balanceCents: 3_500,
      approvalStatus: 'Approved',
      arStatus: 'write-off-request',
      writeOffStatus: 'Pending',
      agingDays: 30,
    });
  });

  it('has no reference when the receivable is not linked to a payment', () => {
    expect(overpaymentRow(row({ originalPaymentId: null }), [], '2026-10-31').originalPaymentRef).toBeNull();
  });

  // Increment 185 (FIN-AR-15 follow-up): a receivable with no balance still shows its A/R status.
  it.each([
    ['open', 'outstanding'],
    ['collected', 'collected'],
    ['written-off', 'written-off'],
    ['submitted', null],
  ])('gives a %s receivable the A/R status %s', (status, expected) => {
    const r = overpaymentRow(row({ status, balanceCents: status === 'open' ? 3_500 : 0 }), [], '2026-10-31');
    expect(r.arStatus).toBe(expected);
    if (status !== 'open') expect(r.agingDays).toBeNull();
  });
});
