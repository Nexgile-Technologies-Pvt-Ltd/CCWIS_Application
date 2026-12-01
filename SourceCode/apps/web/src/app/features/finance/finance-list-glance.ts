import type { StripItem } from '@ccwis/design/angular';
import { tally } from '../../shared/list-glance';

/**
 * Increment 196 (docs/design/ux-redesign-2026-11.md §4): the KPI strips above the finance lists,
 * counted from the rows each page already shows. Counts only, so no figure repeats an amount.
 */
interface Adjusted {
  readonly adjustments: readonly { status: string }[];
}
const awaiting = (r: Adjusted) => r.adjustments.some((a) => a.status === 'submitted');

export function purchaseFigures(
  rows: readonly { remainingCents: number; payments: readonly { status: string }[] }[],
): StripItem[] {
  return tally(rows, { label: 'Authorizations', icon: 'shopping_cart' }, [
    { key: 'inv', label: 'With invoices', icon: 'receipt_long', when: (r) => r.payments.length > 0 },
    {
      key: 'wait',
      label: 'Invoices for approval',
      icon: 'hourglass_empty',
      tone: 'warning',
      when: (r) => r.payments.some((p) => p.status === 'submitted'),
    },
    { key: 'spent', label: 'Nothing left', icon: 'block', tone: 'info', when: (r) => r.remainingCents <= 0 },
  ]);
}

export function paidFigures(
  rows: readonly (Adjusted & { offsetCents: number })[],
  total: string,
): StripItem[] {
  return tally(rows, { label: total, icon: 'payments' }, [
    { key: 'adj', label: 'With adjustments', icon: 'tune', when: (r) => r.adjustments.length > 0 },
    {
      key: 'wait',
      label: 'Adjustments for approval',
      icon: 'hourglass_empty',
      tone: 'warning',
      when: awaiting,
    },
    {
      key: 'off',
      label: 'Offset by receivables',
      icon: 'savings',
      tone: 'info',
      when: (r) => r.offsetCents > 0,
    },
  ]);
}

export function receivableFigures(rows: readonly { status: string }[]): StripItem[] {
  return tally(rows, { label: 'Receivables', icon: 'request_quote' }, [
    {
      key: 'open',
      label: 'Being collected',
      icon: 'savings',
      tone: 'warning',
      when: (r) => r.status === 'open',
    },
    {
      key: 'wait',
      label: 'For approval',
      icon: 'hourglass_empty',
      tone: 'info',
      when: (r) => r.status === 'submitted' || r.status === 'pending',
    },
    {
      key: 'done',
      label: 'Collected',
      icon: 'check_circle',
      tone: 'success',
      when: (r) => r.status === 'collected',
    },
  ]);
}

export function rateFigures(rows: readonly { status: string }[]): StripItem[] {
  return tally(rows, { label: 'Rate rows', icon: 'table_chart' }, [
    {
      key: 'active',
      label: 'In effect',
      icon: 'check_circle',
      tone: 'success',
      when: (r) => r.status === 'active',
    },
    {
      key: 'future',
      label: 'Starting later',
      icon: 'event',
      tone: 'info',
      when: (r) => r.status === 'future',
    },
    { key: 'expired', label: 'Ended', icon: 'history', when: (r) => r.status === 'expired' },
  ]);
}
