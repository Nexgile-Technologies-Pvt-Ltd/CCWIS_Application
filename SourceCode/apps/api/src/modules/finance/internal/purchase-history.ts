/** One row of a purchase authorization's approval history (FD 14 image 8). */
export interface PurchaseHistoryRow {
  /** ISO instant; null for a level still waiting. */
  readonly at: string | null;
  /** FORWARDED FROM: who sent it to this level. */
  readonly forwardedFrom: string | null;
  /** APPROVER ROLE: the level. */
  readonly level: string;
  readonly levelLabel: string;
  /** APPROVED/DENIED BY, and when. */
  readonly decidedAt: string | null;
  readonly decidedBy: string | null;
  /** Approved | Denied | Pending. */
  readonly status: 'Approved' | 'Denied' | 'Pending';
  readonly note: string | null;
}

interface Source {
  readonly status: string;
  readonly levels: readonly string[];
  readonly approvedLevels: number;
  readonly approvals: unknown;
  readonly submittedBy: string | null;
  readonly createdBy: string;
  readonly createdAt: Date;
}

interface Entry {
  readonly level: string;
  readonly by: string;
  readonly at: string;
  readonly note: string | null;
  readonly returned?: boolean;
}

/**
 * Increment 168 (FD 14 image 8, CJAMS approval history: DATE, FORWARDED FROM, ROLE, APPROVED/DENIED
 * BY, APPROVER ROLE, STATUS): each level decided, with who decided it and when, and the level now
 * waiting. The first level is forwarded by the requester, each later one by the previous approver.
 */
export function purchaseHistory(
  row: Source,
  names: Record<string, string>,
  labels: Record<string, string>,
): PurchaseHistoryRow[] {
  const name = (id: string | null) => (id ? (names[id] ?? 'Unknown user') : null);
  const entries = (row.approvals as Entry[] | null) ?? [];
  const out: PurchaseHistoryRow[] = [];
  let from = row.submittedBy ?? row.createdBy;
  let fromAt = row.createdAt.toISOString();
  for (const e of entries) {
    out.push({
      at: fromAt,
      forwardedFrom: name(from),
      level: e.level,
      levelLabel: labels[e.level] ?? e.level,
      decidedBy: name(e.by),
      decidedAt: e.at,
      status: e.returned ? 'Denied' : 'Approved',
      note: e.note,
    });
    from = e.by;
    fromAt = e.at;
  }
  const waiting = row.status === 'submitted' ? row.levels[row.approvedLevels] : undefined;
  if (waiting)
    out.push({
      at: fromAt,
      forwardedFrom: name(from),
      level: waiting,
      levelLabel: labels[waiting] ?? waiting,
      decidedBy: null,
      decidedAt: null,
      status: 'Pending',
      note: null,
    });
  return out;
}
