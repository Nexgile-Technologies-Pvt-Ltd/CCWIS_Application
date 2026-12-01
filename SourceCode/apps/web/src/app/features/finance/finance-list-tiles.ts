import type { KpiTile } from '@ccwis/design/angular';

/**
 * Increment 259 (look kit rollout): the small status tiles over the finance card lists (drawn by
 * `ds-kpi-tiles compact`). Each row falls in exactly one tile, so the tiles also make the rail's
 * donut. Choosing a tile narrows the cards on the page; choosing it again shows them all.
 */

/** One tile per check status of the agency's code table, then "No check status". */
export function checkStatusTiles<T extends { checkStatus: string | null }>(
  options: readonly { key: string; label: string }[],
): KpiTile<T>[] {
  const known = new Set(options.map((o) => o.key));
  return [
    ...options.map((o) => ({
      key: o.key,
      label: o.label,
      context: 'Check status',
      match: (r: T) => r.checkStatus === o.key,
      tone: o.key === 'cancelled' || o.key === 'returned' ? ('warning' as const) : ('info' as const),
      icon: o.key === 'cancelled' || o.key === 'returned' ? 'report' : 'mail',
    })),
    {
      key: 'none',
      label: 'No check status',
      context: 'Not recorded yet',
      match: (r: T) => !r.checkStatus || !known.has(r.checkStatus),
      tone: 'neutral',
      icon: 'remove_circle',
    },
  ];
}

interface PurchaseRow {
  readonly remainingCents: number;
  readonly payments: readonly { status: string }[];
}

/** Purchase authorizations: an invoice waiting, nothing left to pay, invoiced, or no invoice yet. */
export function purchaseTiles<T extends PurchaseRow>(): KpiTile<T>[] {
  const waiting = (r: T) => r.payments.some((p) => p.status === 'submitted');
  return [
    {
      key: 'wait',
      label: 'Invoice for approval',
      context: 'With the fiscal supervisor',
      match: waiting,
      tone: 'warning',
      icon: 'hourglass_empty',
    },
    {
      key: 'spent',
      label: 'Nothing left to pay',
      context: 'Fully invoiced',
      match: (r) => !waiting(r) && r.remainingCents <= 0,
      tone: 'success',
      icon: 'check_circle',
    },
    {
      key: 'inv',
      label: 'Partly invoiced',
      context: 'Some left to pay',
      match: (r) => !waiting(r) && r.remainingCents > 0 && r.payments.length > 0,
      tone: 'info',
      icon: 'file_present',
    },
    {
      key: 'none',
      label: 'No invoice yet',
      context: 'Approved, not invoiced',
      match: (r) => !waiting(r) && r.remainingCents > 0 && r.payments.length === 0,
      tone: 'neutral',
      icon: 'shopping_basket',
    },
  ];
}

/** Receivables by status (the labels the cards' status chips show). */
export function receivableTiles<T extends { status: string }>(label: (s: string) => string): KpiTile<T>[] {
  const tile = (
    key: string,
    statuses: readonly string[],
    context: string,
    tone: KpiTile<T>['tone'],
    icon: string,
  ): KpiTile<T> => ({
    key,
    label: label(key),
    context,
    match: (r) => statuses.includes(r.status),
    tone,
    icon,
  });
  return [
    tile('open', ['open'], 'Being collected', 'warning', 'attach_money'),
    {
      ...tile('submitted', ['submitted', 'pending'], 'Waiting for approval', 'info', 'hourglass_empty'),
      label: 'For approval',
    },
    tile('collected', ['collected'], 'Paid back', 'success', 'check_circle'),
    tile('written-off', ['written-off'], 'No longer collected', 'neutral', 'do_not_disturb'),
    tile('returned', ['returned'], 'Not approved', 'error', 'cancel'),
    tile('cancelled', ['cancelled'], 'Its run was cancelled', 'neutral', 'remove_circle'),
  ];
}

/** Foster care rate rows: in effect, starting later, ended. */
export function rateTiles<T extends { status: string }>(): KpiTile<T>[] {
  return [
    {
      key: 'active',
      label: 'In effect',
      context: 'Rates paid today',
      match: (r) => r.status === 'active',
      tone: 'success',
      icon: 'check_circle',
    },
    {
      key: 'future',
      label: 'Starting later',
      context: 'Not yet in effect',
      match: (r) => r.status === 'future',
      tone: 'info',
      icon: 'event',
    },
    {
      key: 'expired',
      label: 'Ended',
      context: 'Kept for history',
      match: (r) => r.status === 'expired',
      tone: 'neutral',
      icon: 'history',
    },
  ];
}
