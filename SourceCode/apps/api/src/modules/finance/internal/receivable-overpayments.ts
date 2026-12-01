import type { receivable, receivableTransaction } from '@ccwis/db';

type Row = typeof receivable.$inferSelect;
type Entry = typeof receivableTransaction.$inferSelect;

const DAY = 86_400_000;
const APPROVAL: Record<string, string> = {
  pending: 'Pending',
  submitted: 'Pending',
  returned: 'Denied',
  cancelled: 'Cancelled',
};
const DECISION: Record<string, string> = { requested: 'Pending', posted: 'Approved', returned: 'Denied' };

const sum = (rows: readonly Entry[]) => rows.reduce((n, r) => n + r.amountCents, 0);

/** Days between two ISO dates (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
}

/** Receivable status → A/R status (code table `ar-status`). */
const AR_STATUS: Record<string, string> = {
  open: 'outstanding',
  collected: 'collected',
  'written-off': 'written-off',
};

/**
 * The A/R status: Write-Off Request while a write-off waits, else from the receivable's status.
 * Increment 185 (FIN-AR-15 follow-up): a receivable paid off or written off to zero shows Collected
 * or Written Off instead of a blank (product defaults; S1 r147 lists only the values a worker selects).
 */
function arStatus(status: string, established: boolean, writeOffs: readonly Entry[]): string | null {
  if (!established) return null;
  if (writeOffs.some((w) => w.status === 'requested')) return 'write-off-request';
  return AR_STATUS[status] ?? null;
}

/**
 * Increment 169 (S1 r145 Provider Overpayments and r161 Overpayments Collection History): one
 * receivable as CJAMS lists it. The A/R status is derived (Outstanding, or Write-Off Request while a
 * write-off waits), so it never disagrees with the write-off itself; aging counts the days since the
 * receivable was identified while a balance is due.
 */
export function overpaymentRow(r: Row, entries: readonly Entry[], today: string) {
  const own = entries.filter((e) => e.receivableId === r.id);
  const posted = (kind: string) => own.filter((e) => e.kind === kind && e.status === 'posted');
  const writeOffs = own.filter((e) => e.kind === 'write-off');
  const lastWriteOff = writeOffs.at(-1);
  const identifiedOn = r.identifiedOn ?? r.createdAt.toISOString().slice(0, 10);
  const established = !['pending', 'submitted', 'returned', 'cancelled'].includes(r.status);
  return {
    id: r.id,
    receivableNumber: r.receivableNumber,
    providerRefId: r.providerRefId,
    clientPersonId: r.clientPersonId,
    originalPaymentType: r.originalPaymentType,
    originalPaymentId: r.originalPaymentId,
    // FIN-AR-15: payments carry no display number, so the short form of the payment's id stands in.
    originalPaymentRef: r.originalPaymentId ? r.originalPaymentId.slice(0, 8).toUpperCase() : null,
    identifiedOn,
    overpaymentCents: r.originalCents,
    approvalStatus: APPROVAL[r.status] ?? 'Approved',
    serviceFrom: r.serviceFrom,
    serviceTo: r.serviceTo,
    agingDays: established && r.balanceCents > 0 ? Math.max(0, daysBetween(identifiedOn, today)) : null,
    balanceCents: r.balanceCents,
    collectedCents: sum([...posted('receipt'), ...posted('offset')]) - sum(posted('reversal')),
    arStatus: arStatus(r.status, established, writeOffs),
    collectionStatus: r.collectionStatus,
    collectionStatusOn: r.collectionStatusOn,
    writeOffCents: sum(writeOffs.filter((w) => w.status === 'posted')),
    writeOffStatus: lastWriteOff ? (DECISION[lastWriteOff.status] ?? lastWriteOff.status) : null,
    status: r.status,
    reason: r.reason,
    note: r.note,
  };
}

/** FD 14 image 16 Write off History: Submitted By/On, Approved By/On, Write Off Amount, Status. */
export function writeOffHistory(entries: readonly Entry[], names: Record<string, string>) {
  const name = (id: string | null) => (id ? (names[id] ?? 'Unknown user') : null);
  return entries
    .filter((e) => e.kind === 'write-off')
    .map((e) => ({
      id: e.id,
      receivableId: e.receivableId,
      submittedBy: name(e.submittedBy ?? e.createdBy),
      submittedOn: e.createdAt.toISOString(),
      approvedBy: e.status === 'requested' ? null : name(e.decidedBy ?? e.submittedBy),
      approvedOn: e.status === 'requested' ? null : e.updatedAt.toISOString(),
      amountCents: e.amountCents,
      status: DECISION[e.status] ?? e.status,
    }));
}
