import type { StripItem, WidgetAlert, WidgetPerson } from '@ccwis/design/angular';
import type { IveComponent } from '../../core/api/eligibility-types';
import { dueFigures, type GlanceTimer, timerAlerts } from '../../shared/record-glance';

const DONE = ['approved', 'closed'];

/** What the rail reads from an IV-E foster care or assistance determination view. */
export interface GlanceDetermination {
  readonly status: string;
  readonly components: readonly IveComponent[];
  readonly checks: readonly { met: boolean }[];
  readonly child: { id: string; name: string } | null;
  readonly specialist: { id: string; name: string } | null;
  readonly timers?: readonly GlanceTimer[];
  readonly periods?: readonly unknown[];
  readonly caseworker?: { name: string | null } | null;
}

/**
 * Increment 196: the right rail of an IV-E determination (foster care or assistance), from the view
 * the page already loads (timers, components, checks, review periods, specialist). No server
 * behaviour. The `res-h` and `rp-h` figures open the page's sections of those ids.
 */
export function iveFigures(d: GlanceDetermination): StripItem[] {
  const passed = d.components.filter((c) => c.result === 'pass').length;
  const met = d.checks.filter((c) => c.met).length;
  return [
    ...(d.timers && !DONE.includes(d.status) ? dueFigures(d.timers) : []),
    {
      key: 'res-h',
      label: 'Criteria passed',
      value: d.components.length ? `${passed} of ${d.components.length}` : '–',
      tone: !d.components.length ? 'neutral' : passed === d.components.length ? 'success' : 'warning',
      icon: 'fact_check',
      hint: d.components.length ? undefined : 'Not determined',
      action: true,
    },
    ...(d.periods
      ? [
          {
            key: 'rp-h',
            label: 'Review periods',
            value: d.periods.length,
            tone: 'neutral' as const,
            icon: 'date_range',
            action: true,
          },
        ]
      : []),
    ...(d.checks.length
      ? [
          {
            key: 'checks',
            label: 'Checks to send',
            value: `${met} of ${d.checks.length}`,
            tone: met === d.checks.length ? ('success' as const) : ('warning' as const),
            icon: 'checklist',
          },
        ]
      : []),
  ];
}

export function iveAlerts(d: GlanceDetermination): WidgetAlert[] {
  const failed = d.components.filter((c) => c.result === 'fail').length;
  const missing = d.components.filter((c) => c.result === 'missing').length;
  return [
    ...(failed
      ? [
          {
            key: 'failed',
            tone: 'error' as const,
            title: `${failed} ${failed === 1 ? 'criterion' : 'criteria'} not met`,
            detail: 'See the component status',
          },
        ]
      : []),
    ...(missing
      ? [
          {
            key: 'missing',
            tone: 'warning' as const,
            title: `${missing} ${missing === 1 ? 'component lacks' : 'components lack'} information`,
          },
        ]
      : []),
    ...(d.specialist
      ? []
      : [
          {
            key: 'unassigned',
            tone: 'warning' as const,
            title: 'No specialist assigned',
            icon: 'person_off',
          },
        ]),
    ...(d.status === 'returned'
      ? [{ key: 'returned', tone: 'warning' as const, title: 'Returned for changes', icon: 'undo' }]
      : []),
    ...(d.timers && !DONE.includes(d.status) ? timerAlerts(d.timers) : []),
  ];
}

export function ivePeople(d: GlanceDetermination): WidgetPerson[] {
  return [
    ...(d.child
      ? [{ id: `c-${d.child.id}`, name: d.child.name, link: ['/app/persons', d.child.id], roles: ['Child'] }]
      : []),
    ...(d.caseworker?.name ? [{ id: 'cw', name: d.caseworker.name, roles: ['Caseworker'] }] : []),
    ...(d.specialist
      ? [{ id: `s-${d.specialist.id}`, name: d.specialist.name, roles: ['Eligibility specialist'] }]
      : []),
  ];
}
