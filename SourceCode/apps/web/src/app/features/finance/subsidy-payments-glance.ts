import type { StripItem } from '@ccwis/design/angular';
import { shortDate } from '@ccwis/design/time';
import type { CaseSubsidyAgreement, CaseSubsidyPayments } from '../../core/api/ccwis-api';

/** Cents as dollars: 55000 → "$550.00". */
export const dollars = (cents: number) =>
  (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

/** `YYYY-MM` or `YYYY-MM-DD` as "March 2025". */
export function monthName(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export const PROGRAM_LABEL: Record<string, string> = {
  guardianship: 'Guardianship subsidy',
  adoption: 'Adoption subsidy',
};

/** One fact of an agreement's rail card; a fact without data is left out. */
export interface GlanceFact {
  readonly key: 'last' | 'next' | 'rate' | 'suspension';
  readonly label: string;
  readonly value: string;
  readonly detail?: string;
  readonly tone: 'neutral' | 'info' | 'warning' | 'success';
  readonly icon: string;
}

export interface AgreementGlance {
  readonly id: string;
  readonly heading: string;
  readonly facts: readonly GlanceFact[];
}

/**
 * Increment 273: the right rail facts of each subsidy agreement, from the case's payments view only
 * (the last payment, the month the next run pays, the rate in force today and the suspension status).
 * A fact with no data is not shown, and an agreement with no facts has no card.
 */
export function agreementGlances(view: CaseSubsidyPayments): AgreementGlance[] {
  const childName = new Map(view.children.map((c) => [c.personId, c.name]));
  const many = view.agreements.length > 1;
  return view.agreements
    .map((a) => ({
      id: a.id,
      heading: `${PROGRAM_LABEL[a.program] ?? a.program}${many ? ` · ${childName.get(a.childPersonId) ?? ''}` : ''}`,
      facts: factsOf(a),
    }))
    .filter((g) => g.facts.length > 0);
}

function factsOf(a: CaseSubsidyAgreement): GlanceFact[] {
  const out: GlanceFact[] = [];
  if (a.suspension)
    out.push(
      a.suspension.state === 'suspended'
        ? {
            key: 'suspension',
            label: 'Payments',
            value: `Suspended from ${shortDate(a.suspension.fromOn)}`,
            ...(a.suspension.toOn
              ? { detail: `to ${shortDate(a.suspension.toOn)}` }
              : { detail: 'No end date' }),
            tone: 'warning',
            icon: 'warning',
          }
        : {
            key: 'suspension',
            label: 'Suspension',
            value: 'Waiting for the supervisor',
            detail: `From ${shortDate(a.suspension.fromOn)}; payments continue until approved`,
            tone: 'info',
            icon: 'hourglass_empty',
          },
    );
  if (a.currentRate)
    out.push({
      key: 'rate',
      label: 'Current rate',
      value: `${dollars(a.currentRate.monthlyCents)} a month`,
      detail: [
        `${dollars(a.currentRate.dailyRateCents)} a day for partial months`,
        a.currentRate.endOn ? `through ${shortDate(a.currentRate.endOn)}` : '',
        a.currentRate.payeeName ? `paid to ${a.currentRate.payeeName}` : '',
      ]
        .filter(Boolean)
        .join(', '),
      tone: 'neutral',
      icon: 'attach_money',
    });
  if (a.lastPayment)
    out.push({
      key: 'last',
      label: 'Last payment',
      value: dollars(a.lastPayment.amountCents),
      detail: `${monthName(a.lastPayment.periodMonth)}${a.lastPayment.paymentDate ? `, paid ${shortDate(a.lastPayment.paymentDate)}` : ''}`,
      tone: 'success',
      icon: 'check_circle',
    });
  if (a.nextPaymentMonth)
    out.push({
      key: 'next',
      label: 'Next payment',
      value: monthName(a.nextPaymentMonth),
      detail: 'Paid by the subsidy run of that month',
      tone: 'info',
      icon: 'event',
    });
  return out;
}

/** The rail's figures: payments listed and the total paid. */
export function paymentFigures(view: CaseSubsidyPayments): StripItem[] {
  const paid = view.payments.filter((p) => p.status === 'paid');
  const pending = view.payments.length - paid.length;
  return [
    {
      key: 'paid',
      label: 'Paid',
      value: dollars(paid.reduce((n, p) => n + p.amountCents, 0)),
      tone: 'success',
      icon: 'check_circle',
    },
    { key: 'lines', label: 'Payments', value: paid.length, tone: 'neutral', icon: 'list' },
    ...(pending
      ? [
          {
            key: 'pending',
            label: 'In a run',
            value: pending,
            tone: 'info' as const,
            icon: 'hourglass_empty',
          },
        ]
      : []),
  ];
}
