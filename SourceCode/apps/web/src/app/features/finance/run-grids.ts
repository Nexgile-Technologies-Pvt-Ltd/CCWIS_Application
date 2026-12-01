import { type GridColumn, shortDate } from '@ccwis/design/angular';
import type { PaymentRunView } from '../../core/api/ccwis-api';

type Item<K extends keyof PaymentRunView> =
  NonNullable<PaymentRunView[K]> extends readonly (infer T)[] ? T : never;
type Label = (table: string, key: string) => string;
type Money = (cents: number) => string;

/** Increment 273: the payment type of a subsidy line, by program. */
export const SUBSIDY_TYPE: Record<string, string> = {
  guardianship: 'Guardianship subsidy',
  adoption: 'Adoption subsidy',
};

const range = (from: string, to: string) => `${shortDate(from)} to ${shortDate(to)}`;
const signed = (money: Money, cents: number) => (cents < 0 ? `Recovery ${money(-cents)}` : money(cents));

/** The payment run's lists on the shared grid (increment 82). */
export function runGrids(label: Label, money: Money) {
  const vendor: GridColumn<Item<'vendorPayments'>>[] = [
    { key: 'vendor', label: 'Vendor', value: (p) => p.vendor },
    { key: 'invoice', label: 'Invoice', value: (p) => p.invoiceNumber },
    { key: 'pa', label: 'Authorization', value: (p) => p.authorizationNumber ?? '—' },
    {
      key: 'service',
      label: 'Service delivered',
      value: (p) => shortDate(p.serviceOn),
      sortValue: (p) => p.serviceOn,
    },
    {
      key: 'amount',
      label: 'Amount',
      align: 'end',
      value: (p) => money(p.amountCents),
      sortValue: (p) => p.amountCents,
    },
  ];
  const ancillary: GridColumn<Item<'ancillaryPayments'>>[] = [
    { key: 'provider', label: 'Provider', value: (p) => p.providerName },
    { key: 'type', label: 'Type', value: (p) => label('ancillary-payment-type', p.paymentType) },
    { key: 'dates', label: 'Dates', value: (p) => range(p.fromOn, p.toOn), sortValue: (p) => p.fromOn },
    {
      key: 'amount',
      label: 'Amount',
      align: 'end',
      value: (p) => money(p.amountCents),
      sortValue: (p) => p.amountCents,
    },
  ];
  const ancillaryAdjustments: GridColumn<Item<'ancillaryAdjustments'>>[] = [
    { key: 'provider', label: 'Provider', value: (a) => a.providerName },
    { key: 'reason', label: 'Reason', value: (a) => label('adjustment-reason', a.reason) },
    {
      key: 'amount',
      label: 'Amount',
      align: 'end',
      value: (a) => signed(money, a.amountCents),
      sortValue: (a) => a.amountCents,
    },
  ];
  // Increment 273: the subsidy run's lines (one per rate period month), with Payment and Detail IDs.
  const subsidy: GridColumn<Item<'subsidyPayments'>>[] = [
    { key: 'number', label: 'Payment ID', value: (p) => p.paymentNumber ?? '—' },
    { key: 'detail', label: 'Detail ID', value: (p) => p.detailNumber ?? '—' },
    { key: 'payee', label: 'Payee', value: (p) => p.providerName },
    { key: 'child', label: 'Child', value: (p) => p.childName },
    { key: 'type', label: 'Type', value: (p) => SUBSIDY_TYPE[p.program] ?? p.program },
    {
      key: 'service',
      label: 'Service',
      value: (p) => range(p.serviceFrom, p.serviceTo),
      sortValue: (p) => p.serviceFrom,
    },
    { key: 'days', label: 'Days', align: 'end', value: (p) => String(p.days), sortValue: (p) => p.days },
    {
      key: 'monthly',
      label: 'Monthly amount',
      align: 'end',
      value: (p) => money(p.monthlyCents),
      sortValue: (p) => p.monthlyCents,
    },
    {
      key: 'amount',
      label: 'Amount',
      align: 'end',
      value: (p) => money(p.amountCents),
      sortValue: (p) => p.amountCents,
    },
    { key: 'funding', label: 'Funding', value: (p) => label('funding-source', p.fundingSource) },
  ];
  const maintenance: GridColumn<Item<'payments'>>[] = [
    { key: 'provider', label: 'Provider', value: (p) => p.providerName },
    { key: 'child', label: 'Child', value: (p) => p.childName },
    {
      key: 'service',
      label: 'Service',
      value: (p) => range(p.serviceFrom, p.serviceTo),
      sortValue: (p) => p.serviceFrom,
    },
    { key: 'days', label: 'Days', align: 'end', value: (p) => String(p.days), sortValue: (p) => p.days },
    {
      key: 'rate',
      label: 'Daily rate',
      align: 'end',
      value: (p) => money(p.dailyRateCents),
      sortValue: (p) => p.dailyRateCents,
    },
    {
      key: 'amount',
      label: 'Amount',
      align: 'end',
      value: (p) => money(p.amountCents),
      sortValue: (p) => p.amountCents,
    },
    { key: 'funding', label: 'Funding', value: (p) => label('funding-source', p.fundingSource) },
  ];
  const maintenanceAdjustments: GridColumn<Item<'maintenanceAdjustments'>>[] = [
    { key: 'provider', label: 'Provider', value: (a) => a.providerName },
    {
      key: 'service',
      label: 'Service',
      value: (a) => range(a.serviceFrom, a.serviceTo),
      sortValue: (a) => a.serviceFrom,
    },
    { key: 'reason', label: 'Reason', value: (a) => label('adjustment-reason', a.reason) },
    {
      key: 'amount',
      label: 'Amount',
      align: 'end',
      value: (a) => signed(money, a.amountCents),
      sortValue: (a) => a.amountCents,
    },
    { key: 'funding', label: 'Funding', value: (a) => label('funding-source', a.fundingSource) },
  ];
  return {
    vendor,
    ancillary,
    ancillaryAdjustments,
    subsidy,
    maintenance,
    maintenanceAdjustments,
  };
}
