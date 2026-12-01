import type { SectionMenuItem } from '@ccwis/design/menu';

/**
 * Increment 200: the section menus of the long one-page records and of the provider account (as
 * data, so the menu-icon unit test checks them). Each item moves to its section heading (links)
 * or opens its tab; every item has an icon (standing rule 2026-11-04).
 */

/** IV-E determination (increment 188, IVE-FC-10). */
export const IVE_SECTIONS: readonly SectionMenuItem[] = [
  { id: 'res-h', label: 'Eligibility details', icon: 'account_balance' },
  { id: 'st1-h', label: 'Eligibility worksheet', icon: 'list' },
  { id: 'att-h', label: 'Attachment', icon: 'attach_file' },
  { id: 'rep-h', label: 'Reports', icon: 'assessment' },
  { id: 'dis-h', label: 'Disposition', icon: 'verified' },
];

/** Client payments (increment 196). */
export const CLIENT_PAYMENT_SECTIONS: readonly SectionMenuItem[] = [
  { id: 'cp-client', label: 'Client', icon: 'person' },
  { id: 'cp-history', label: 'Payment history', icon: 'history' },
  { id: 'cp-alloc', label: 'Funding source allocation', icon: 'attach_money' },
];

/** Provider payment history (increment 196). */
export const PROVIDER_PAYMENT_SECTIONS: readonly SectionMenuItem[] = [
  { id: 'pp-sum', label: 'Summary', icon: 'grid_view' },
  { id: 'pp-detail', label: 'Detail', icon: 'list' },
];

/** An AFCARS file (increment 196). */
export const AFCARS_SECTIONS: readonly SectionMenuItem[] = [
  { id: 'q-h', label: 'Data quality by element', icon: 'insights' },
  { id: 'err-h', label: 'Records to correct', icon: 'edit' },
  { id: 'gap-h', label: 'Elements not collected yet', icon: 'error_outline' },
];

/** A NYTD file (increment 196). */
export const NYTD_SECTIONS: readonly SectionMenuItem[] = [
  { id: 'nytd-p-h', label: 'Outcomes participation', icon: 'people' },
  { id: 'nytd-q-h', label: 'Errors by element', icon: 'error_outline' },
  { id: 'nytd-err-h', label: 'Youth to correct', icon: 'edit' },
];

/** A case's finance record: the sections it has. */
export function financeCaseSections(s: { hasExpenses: boolean; hasPurchases: boolean }): SectionMenuItem[] {
  return [
    ...(s.hasExpenses ? [{ id: 'ex-h', label: 'Provider expenses', icon: 'store' } as const] : []),
    ...(s.hasPurchases ? [{ id: 'pa-h', label: 'Purchases', icon: 'shopping_basket' } as const] : []),
  ];
}

/** A provider's accounts receivable (increment 187, FIN-AR-32): tabs. */
export const PROVIDER_ACCOUNT_TABS = [
  { key: 'summary', label: 'Summary', icon: 'grid_view' },
  { key: 'overpayments', label: 'Provider overpayments', icon: 'attach_money' },
  { key: 'collections', label: 'Overpayments collection history', icon: 'history' },
  { key: 'plans', label: 'Payment plan', icon: 'event' },
  { key: 'documents', label: 'Documents', icon: 'file_present' },
] as const satisfies readonly { key: string; label: string; icon: SectionMenuItem['icon'] }[];
