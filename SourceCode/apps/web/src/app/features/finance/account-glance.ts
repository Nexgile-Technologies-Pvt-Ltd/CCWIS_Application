import type { StripItem, TimelineEntry, WidgetAlert } from '@ccwis/design/angular';
import type { AccountView } from './provider-account.types';

const AGED = 90;
const PENDING = ['requested', 'pending'];

/**
 * Increment 196: the provider account's right rail, from the account view the page already loads
 * (overpayments, collections, write-offs, payment plans). Counts and ages only; the balances are in
 * the Summary tab. Figure keys are tab keys, so choosing a figure opens its tab.
 */
export const accountGlance = {
  figures(v: AccountView): StripItem[] {
    const open = v.overpayments.filter((o) => o.status === 'open');
    const oldest = Math.max(0, ...open.map((o) => o.agingDays ?? 0));
    const plans = v.paymentPlans.filter((p) => p.status === 'active').length;
    return [
      {
        key: 'overpayments',
        label: 'Open receivables',
        value: open.length,
        tone: open.length ? 'warning' : 'success',
        icon: 'request_quote',
        action: true,
      },
      {
        key: 'aging',
        label: 'Oldest open',
        value: open.length ? `${oldest} d` : '–',
        tone: oldest > AGED ? 'error' : 'neutral',
        icon: 'hourglass_bottom',
        hint: oldest > AGED ? `over ${AGED} days` : undefined,
      },
      {
        key: 'collections',
        label: 'Collections',
        value: v.collections.length,
        tone: 'neutral',
        icon: 'savings',
        action: true,
      },
      {
        key: 'plans',
        label: 'Active plans',
        value: plans,
        tone: 'neutral',
        icon: 'event_repeat',
        action: true,
      },
    ];
  },

  alerts(v: AccountView): WidgetAlert[] {
    const aged = v.overpayments.filter((o) => o.status === 'open' && (o.agingDays ?? 0) > AGED).length;
    const writeOffs = v.writeOffs.filter((w) => PENDING.includes(w.status)).length;
    const entries = v.collections.filter((c) => PENDING.includes(c.status)).length;
    return [
      ...(aged
        ? [
            {
              key: 'aged',
              tone: 'warning' as const,
              title: `${aged} open ${aged === 1 ? 'receivable' : 'receivables'} past ${AGED} days`,
              icon: 'schedule',
            },
          ]
        : []),
      ...(writeOffs
        ? [{ key: 'wo', tone: 'info' as const, title: 'Write-off waiting for a decision', icon: 'gavel' }]
        : []),
      ...(entries
        ? [
            {
              key: 'entries',
              tone: 'info' as const,
              title: `${entries} collection ${entries === 1 ? 'entry' : 'entries'} not yet approved`,
              icon: 'hourglass_empty',
            },
          ]
        : []),
    ];
  },

  activity(v: AccountView, kind: (k: string) => string): TimelineEntry[] {
    return v.collections.map((c) => ({
      at: c.receivedOn,
      title: `${kind(c.kind)} recorded`,
      detail: c.receivableNumber ? `Receivable ${c.receivableNumber}` : '',
      category: 'Collection',
      icon: 'savings',
      tone: 'info' as const,
    }));
  },
};
