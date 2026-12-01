import type { SectionMenuGroup, SectionMenuItem, StripItem, WidgetAlert } from '@ccwis/design/angular';
import type { PaymentRunView } from '../../core/api/ccwis-api';

/**
 * Increment 259 (look kit): the run's numbered section menu. Every section shows on the page, so
 * each item is a link to its heading (`mode="links"`); a section the run type does not have is not
 * listed. Counts are the rows each section lists.
 */
export function runMenu(r: PaymentRunView): SectionMenuGroup[] {
  const item = (id: string, label: string, icon: SectionMenuItem['icon'], n?: number): SectionMenuItem => ({
    id,
    label,
    icon,
    ...(n === undefined ? {} : { marks: { count: n, countOf: ['row', 'rows'] as const } }),
  });
  const items: SectionMenuItem[] = [];
  if (r.receivables) items.push(item('rr-h', 'Receivables', 'attach_money'));
  if (r.type === 'vendor')
    items.push(item('vp-h', 'Vendor payments', 'store', r.vendorPayments?.length ?? 0));
  else if (r.type === 'ancillary') {
    items.push(item('anc-h', 'Ancillary payments', 'shopping_basket', r.ancillaryPayments?.length ?? 0));
    if (r.ancillaryAdjustments?.length)
      items.push(item('adj-h', 'Adjustments', 'edit', r.ancillaryAdjustments.length));
  } else if (r.type === 'subsidy')
    items.push(item('sp-h', 'Subsidy payments', 'people', r.subsidyPayments?.length ?? 0));
  else {
    items.push(item('pay-h', 'Payments', 'attach_money', r.payments.length));
    if (r.maintenanceAdjustments?.length)
      items.push(item('madj-h', 'Adjustments of earlier payments', 'edit', r.maintenanceAdjustments.length));
  }
  return [{ items }];
}

/** The rows a run lists for its type, with who is paid on each. */
function payees(r: PaymentRunView): { rows: number; payees: number; adjustments: number } {
  const who: string[] =
    r.type === 'vendor'
      ? (r.vendorPayments ?? []).map((p) => p.vendor)
      : r.type === 'ancillary'
        ? (r.ancillaryPayments ?? []).map((p) => p.providerName)
        : r.type === 'subsidy'
          ? (r.subsidyPayments ?? []).map((p) => p.providerName)
          : r.payments.map((p) => p.providerName);
  const adjustments =
    r.type === 'ancillary'
      ? (r.ancillaryAdjustments?.length ?? 0)
      : r.type === 'maintenance'
        ? (r.maintenanceAdjustments?.length ?? 0)
        : 0;
  return { rows: who.length, payees: new Set(who).size, adjustments };
}

/**
 * Increment 196: the payment run's right rail, from the run view the page already loads. Counts and
 * shares only (the amounts are in the summary header), so no figure repeats a header value.
 */
export function runFigures(r: PaymentRunView): StripItem[] {
  const p = payees(r);
  const hidden = (r.hidden?.payments ?? 0) + (r.hidden?.other ?? 0);
  // Increment 199: no share of an empty run (a dash, not a made-up 0%).
  const share = r.totalCents > 0 ? `${Math.round((r.iveCents / r.totalCents) * 100)}%` : '–';
  return [
    { key: 'rows', label: 'Rows listed', value: p.rows, tone: 'neutral', icon: 'receipt_long' },
    { key: 'payees', label: 'Payees', value: p.payees, tone: 'neutral', icon: 'people' },
    {
      key: 'share',
      label: 'IV-E share',
      value: share,
      tone: 'info',
      icon: 'account_balance',
      hint: 'of the run total',
    },
    ...(r.type === 'ancillary' || r.type === 'maintenance'
      ? [{ key: 'adj', label: 'Adjustments', value: p.adjustments, tone: 'neutral' as const, icon: 'tune' }]
      : []),
    ...(hidden
      ? [{ key: 'hidden', label: 'Not listed', value: hidden, tone: 'warning' as const, icon: 'lock' }]
      : []),
  ];
}

export function runAlerts(r: PaymentRunView): WidgetAlert[] {
  return [
    ...(r.status === 'returned'
      ? [
          {
            key: 'returned',
            tone: 'warning' as const,
            title: 'Sent back by the fiscal supervisor',
            icon: 'undo',
          },
        ]
      : []),
    ...(r.status === 'draft'
      ? [{ key: 'draft', tone: 'info' as const, title: 'Not yet sent for approval', icon: 'edit' }]
      : []),
    ...(r.status === 'submitted'
      ? [{ key: 'waiting', tone: 'info' as const, title: 'Approval pending', icon: 'hourglass_empty' }]
      : []),
    ...((r.hidden?.payments ?? 0) + (r.hidden?.other ?? 0)
      ? [
          {
            key: 'hidden',
            tone: 'info' as const,
            title: 'Restricted rows left out',
            detail: 'The totals include them',
            icon: 'lock',
          },
        ]
      : []),
  ];
}
