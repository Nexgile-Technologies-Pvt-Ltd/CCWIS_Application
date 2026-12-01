import { type GridColumn, type KpiTile, shortDate } from '@ccwis/design/angular';
import type { PaymentRunRow, ValidationRow } from '../../core/api/ccwis-api';

/**
 * The finance page's lists on the shared grid (increment 82): placement validations with their KPI
 * tiles and the Validate action, and payment runs.
 */
export function validationColumns(
  label: (s: string) => string,
  validate: ((v: ValidationRow) => void) | null,
  busy: () => boolean,
): GridColumn<ValidationRow>[] {
  return [
    { key: 'child', label: 'Child', value: (v) => v.childName },
    {
      key: 'case',
      label: 'Case',
      value: (v) => v.caseNumber,
      link: (v) => `/app/casework/cases/${v.caseId}`,
    },
    { key: 'provider', label: 'Provider', value: (v) => v.providerName },
    {
      key: 'days',
      label: 'Days',
      value: (v) => `${v.days} (${shortDate(v.serviceFrom)} to ${shortDate(v.serviceTo)})`,
      sortValue: (v) => v.days,
    },
    {
      key: 'status',
      label: 'Status',
      value: (v) => label(v.status),
      // Increment 259 (look kit): the status as a pill in the tone of its tile.
      pill: (v) => VALIDATION_TILES.find((t) => t.key === v.status)?.tone ?? 'neutral',
    },
    {
      key: 'exceptions',
      label: 'Exceptions',
      value: (v) => v.exceptions.map((e) => e.message).join('; ') || '—',
    },
    ...(validate
      ? [
          {
            key: 'action',
            label: 'Action',
            value: () => '',
            action: {
              label: (v: ValidationRow) => (v.status === 'validated' ? 'Validated' : 'Validate'),
              run: validate,
              ariaLabel: (v: ValidationRow) =>
                v.status === 'validated' ? `Validated ${v.childName}` : `Validate ${v.childName}`,
              disabled: (v: ValidationRow) => v.status === 'validated' || busy(),
            },
          },
        ]
      : []),
  ];
}

export const VALIDATION_TILES: KpiTile<ValidationRow>[] = [
  {
    key: 'pending',
    label: 'To validate',
    context: 'Months waiting for the worker',
    match: (v) => v.status === 'pending',
    tone: 'info',
    icon: 'hourglass_empty',
  },
  {
    key: 'exception',
    label: 'Exceptions',
    context: 'A rule needs attention',
    match: (v) => v.status === 'exception',
    tone: 'error',
    icon: 'error',
  },
  {
    key: 'validated',
    label: 'Validated',
    context: 'Ready for the payment run',
    match: (v) => v.status === 'validated',
    tone: 'success',
    icon: 'check_circle',
  },
];

/** Increment 259: the tone of each payment run status (finance.payment-run). */
export const RUN_TONE: Record<string, 'info' | 'success' | 'warning' | 'error' | 'neutral'> = {
  draft: 'neutral',
  submitted: 'warning',
  returned: 'error',
  approved: 'success',
  cancelled: 'neutral',
};

export function runColumns(
  type: (t: string) => string,
  status: (s: string) => string,
  money: (cents: number) => string,
): GridColumn<PaymentRunRow>[] {
  return [
    {
      key: 'month',
      label: 'Month',
      value: (r) => r.periodMonth.slice(0, 7),
      link: (r) => `/app/finance/runs/${r.id}`,
    },
    { key: 'type', label: 'Run', value: (r) => type(r.type) },
    // Increment 259 (look kit): the run's status as a pill in its tone.
    {
      key: 'status',
      label: 'Status',
      value: (r) => status(r.status),
      pill: (r) => RUN_TONE[r.status] ?? 'neutral',
    },
    {
      key: 'count',
      label: 'Payments',
      value: (r) => String(r.paymentCount),
      sortValue: (r) => r.paymentCount,
    },
    {
      key: 'total',
      label: 'Total',
      align: 'end',
      value: (r) => money(r.totalCents),
      sortValue: (r) => r.totalCents,
    },
    {
      key: 'ive',
      label: 'Title IV-E',
      align: 'end',
      value: (r) => money(r.iveCents),
      sortValue: (r) => r.iveCents,
    },
  ];
}
