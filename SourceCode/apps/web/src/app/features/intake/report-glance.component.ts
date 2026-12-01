import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import {
  AlertsWidgetComponent,
  BadgeComponent,
  IconComponent,
  KpiStripComponent,
  PeopleWidgetComponent,
  SectionCardComponent,
  type StripItem,
  TimelineComponent,
  type WidgetAlert,
  type WidgetPerson,
} from '@ccwis/design/angular';
import type { ReportView } from '../../core/api/ccwis-api';
import { toTimeline } from '../../shared/history';
import { ageText, CodeLabels, personName } from '../../shared/labels';
// Which section answers each submit check (the intake sections of increment 113).
import { checkSection, stepsFor } from './intake-steps';

export interface SubmitCheck {
  readonly key: string;
  readonly label: string;
  readonly met: boolean;
}

/**
 * Increment 137: "Report at a glance", the right rail beside every section of an intake (draft or
 * decided). Increment 192 (docs/design/ux-redesign-2026-11.md): at-a-glance figures, alerts and
 * flags, what is still needed to submit (each item linked to its section), the response once the
 * screening set it, the persons involved with their roles and the recent activity. The page's
 * `ds-record-layout` gives the rail its landmark ("Report at a glance").
 */
@Component({
  selector: 'ccwis-report-glance',
  imports: [
    AlertsWidgetComponent,
    BadgeComponent,
    IconComponent,
    KpiStripComponent,
    PeopleWidgetComponent,
    SectionCardComponent,
    TimelineComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-kpi-strip label="Report at a glance figures" [items]="figures()" stacked (picked)="go.emit($event)" />
    <ds-alerts-widget [alerts]="alerts()" />
    <!-- A decided report shows its checklist only when the server still reports one. -->
    @if (!submitted() || checks().length) {
      <ds-section-card [heading]="submitted() ? 'Submitted with' : 'Ready to submit'" dense>
        <ul class="checks">
          @for (c of checks(); track c.key) {
            <li [class]="c.met ? 'is-met' : 'is-missing'">
              <ds-icon
                [name]="c.met ? 'check_circle' : 'radio_button_unchecked'"
                [size]="18"
                [class]="c.met ? 'met' : 'missing'"
              />
              <span class="sr-only">{{ c.met ? 'Done:' : 'Missing:' }}</span>
              @if (sectionOf(c.key); as s) {
                <button type="button" class="link" (click)="go.emit(s)">{{ c.label }}</button>
              } @else {
                <span>{{ c.label }}</span>
              }
            </li>
          } @empty {
            <li class="ds-muted">Nothing is required before submitting.</li>
          }
        </ul>
      </ds-section-card>
    }
    @if (report().screening; as s) {
      <ds-section-card class="response" heading="Response" dense>
        <p class="big">{{ s.responseHours === 0 ? 'Immediate' : 'Within ' + s.responseHours + ' hours' }}</p>
        <ds-badge [tone]="s.pathway === 'ir' ? 'warning' : 'info'">{{ s.pathwayLabel }}</ds-badge>
      </ds-section-card>
    }
    <ds-people-widget heading="People on this report" [people]="people()" empty="No persons added yet.">
      <button actions type="button" class="ds-btn small" (click)="go.emit('people')">
        Open<span class="sr-only"> persons involved</span>
      </button>
    </ds-people-widget>
    <!-- Increment 224 (intake redesign): named as in the mockup. -->
    <ds-section-card heading="Recent activity" dense>
      <ds-timeline
        label="Latest report activity"
        [entries]="timeline()"
        compact
        [filterable]="false"
        [limit]="3"
        historyLabel="See all activity"
        (fullHistory)="go.emit('record-history')"
      />
    </ds-section-card>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--density-gap);
      min-width: 0;
    }
    .checks {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    /* Unified pass (U-INTAKE): one item per line with even spacing; a filled tick for met items
       and an open circle for missing ones (shape, not colour alone), the icon on the first line. */
    .checks {
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
    }
    .checks li {
      display: flex;
      gap: var(--space-2);
      align-items: flex-start;
      padding: var(--space-1) 0;
      font-size: var(--text-sm);
      line-height: 1.4;
    }
    .checks li + li {
      border-top: 1px solid var(--line-soft);
      padding-top: var(--space-2);
    }
    .checks ds-icon {
      flex: none;
      margin-top: 0.05rem;
    }
    .met {
      color: var(--success);
    }
    .missing {
      color: var(--warning-ink);
    }
    .is-met .link {
      color: var(--muted);
    }
    .link {
      font: inherit;
      background: none;
      border: 0;
      padding: 0;
      color: var(--link);
      text-decoration: underline;
      cursor: pointer;
      text-align: left;
    }
    .big {
      font-size: var(--text-xl);
      font-weight: 700;
      margin: 0 0 var(--space-2);
    }
  `,
})
export class ReportGlanceComponent {
  private readonly codes = inject(CodeLabels);
  readonly report = input.required<ReportView>();
  /** The live checklist (the draft's own, or the report's as last saved). */
  readonly checks = input<readonly SubmitCheck[]>([]);
  readonly go = output<string>();
  protected readonly submitted = computed(() => !['draft', 'returned'].includes(this.report().status));
  protected readonly timeline = computed(() => toTimeline(this.report().history ?? []));

  protected readonly figures = computed<StripItem[]>(() => {
    const r = this.report();
    const met = this.checks().filter((c) => c.met).length;
    const total = this.checks().length;
    return [
      ...(total
        ? [
            {
              key: 'review',
              label: 'Checks met',
              value: `${met}/${total}`,
              tone: met === total ? ('success' as const) : ('warning' as const),
              icon: met === total ? 'check_circle' : 'schedule',
              action: true,
            },
          ]
        : []),
      {
        key: 'people',
        label: 'Persons',
        value: r.participants.length,
        tone: 'neutral',
        icon: 'people',
        action: true,
      },
      ...(r.intake.screens
        ? [
            {
              key: 'happened',
              label: 'Allegations',
              value: r.allegations.length,
              tone: 'neutral' as const,
              icon: 'report',
              action: true,
            },
          ]
        : []),
    ];
  });

  protected readonly alerts = computed<WidgetAlert[]>(() => {
    const r = this.report();
    return [
      ...(r.immediateCriteria.length
        ? [
            {
              key: 'immediate',
              tone: 'error' as const,
              title: 'Immediate response criteria',
              detail: r.immediateCriteria.map((k) => this.codes.label('immediate-criterion', k)).join(', '),
            },
          ]
        : []),
      ...(r.restricted
        ? [{ key: 'restricted', tone: 'warning' as const, title: 'Restricted record', icon: 'lock' }]
        : []),
      ...(r.status === 'returned'
        ? [
            {
              key: 'returned',
              tone: 'warning' as const,
              title: 'Returned by the supervisor',
              detail: r.decisionReason ?? '',
            },
          ]
        : []),
    ];
  });

  protected readonly people = computed<WidgetPerson[]>(() =>
    this.report().participants.map((p) => ({
      id: p.id,
      name: personName(p.person),
      link: ['/app/persons', p.personId],
      detail: ageText(p.person?.birthDate),
      roles: p.roles.map((k) => this.codes.label('participant-role', k)),
    })),
  );

  protected sectionOf(key: string): string | null {
    return checkSection(key, stepsFor(this.report())) ?? null;
  }
}
