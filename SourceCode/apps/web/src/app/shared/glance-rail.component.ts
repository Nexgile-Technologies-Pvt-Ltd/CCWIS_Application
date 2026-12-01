import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import {
  AlertsWidgetComponent,
  dueInfo,
  IconComponent,
  KpiStripComponent,
  PeopleWidgetComponent,
  SectionCardComponent,
  shortDateTime,
  type StripItem,
  TimelineComponent,
  type TimelineEntry,
  type WidgetAlert,
  type WidgetPerson,
} from '@ccwis/design/angular';
import type { GlanceTimer } from './record-glance';

/** One label-over-value fact in the rail (e.g. "Approved by"). */
export interface GlanceFact {
  readonly label: string;
  readonly value: string;
}

/**
 * Increment 196: the right rail of a record page that is not a case (IV-E determination, payment
 * run, federal file, QA review, certificate…), built like the case rail of increment 193
 * (docs/design/ux-redesign-2026-11.md §2). Every input is optional except the figures: a page passes
 * only what it already loads. `picked` emits the key of a figure with `action: true` (the page opens
 * the section behind it). Extra page-specific widgets go in the default slot, after the alerts.
 */
@Component({
  selector: 'ccwis-glance-rail',
  imports: [
    AlertsWidgetComponent,
    IconComponent,
    KpiStripComponent,
    PeopleWidgetComponent,
    SectionCardComponent,
    TimelineComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-kpi-strip [label]="label() + ' figures'" [items]="figures()" stacked (picked)="picked.emit($event)" />
    @if (alerts(); as a) {
      <ds-alerts-widget [alerts]="a" />
    }
    <ng-content />
    @if (timers(); as ts) {
      <ds-section-card [heading]="dueHeading()" dense>
        <ul class="due-list">
          @for (t of ts; track t.key) {
            @if (due(t.dueAt); as d) {
              <li>
                <span class="mark" [class]="'mark tone-' + d.tone"
                  ><ds-icon [name]="d.icon" [size]="16"
                /></span>
                <span class="who">
                  <strong>{{ t.label.split(' · ')[0] }}</strong>
                  <span class="ds-muted">by {{ dateTime(t.dueAt) }}</span>
                </span>
                <span class="pill" [class]="'pill tone-' + d.tone">{{ d.label }}</span>
              </li>
            }
          } @empty {
            <li class="ds-muted">Nothing due.</li>
          }
        </ul>
      </ds-section-card>
    }
    @if (facts(); as fs) {
      <ds-section-card [heading]="factsHeading()" dense>
        <dl class="facts">
          @for (f of fs; track f.label) {
            <div>
              <dt>{{ f.label }}</dt>
              <dd>{{ f.value }}</dd>
            </div>
          }
        </dl>
      </ds-section-card>
    }
    @if (people(); as ps) {
      <ds-people-widget [heading]="peopleHeading()" [people]="ps" />
    }
    @if (activity(); as es) {
      <ds-section-card heading="Recent activity" dense>
        <ds-timeline
          [label]="'Recent activity of the ' + label().toLowerCase()"
          [entries]="es"
          compact
          [filterable]="false"
          [limit]="5"
          [historyLabel]="historyLabel()"
          (fullHistory)="fullHistory.emit()"
        />
      </ds-section-card>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--density-gap);
    }
    .due-list {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .due-list li {
      display: flex;
      gap: var(--space-2);
      align-items: center;
      padding: var(--space-2) 0;
      border-bottom: 1px solid var(--border);
      font-size: var(--text-sm);
    }
    .due-list li:last-child {
      border-bottom: 0;
    }
    .who {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
    }
    .mark {
      width: 1.75rem;
      height: 1.75rem;
      border-radius: var(--radius-md);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: var(--surface-sunken);
      color: var(--info);
      flex: none;
    }
    .mark.tone-error {
      color: var(--error);
    }
    .pill {
      font-size: var(--text-xs);
      font-weight: 700;
      border-radius: var(--radius-pill);
      padding: 0.1rem 0.5rem;
      border: 1px solid var(--info);
      background: var(--surface-sunken);
      white-space: nowrap;
    }
    .pill.tone-error {
      border-color: var(--error);
    }
    .pill.tone-warning {
      border-color: var(--warning);
    }
    .facts {
      display: grid;
      gap: var(--space-2);
      margin: 0;
      font-size: var(--text-sm);
    }
    .facts dt {
      color: var(--muted);
      font-size: var(--text-xs);
      font-weight: 600;
    }
    .facts dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
  `,
})
export class GlanceRailComponent {
  /** The record, e.g. "Determination at a glance"; names the figures and the activity list. */
  readonly label = input.required<string>();
  readonly figures = input.required<readonly StripItem[]>();
  readonly alerts = input<readonly WidgetAlert[] | null>(null);
  readonly timers = input<readonly GlanceTimer[] | null>(null);
  readonly dueHeading = input('Coming due');
  readonly facts = input<readonly GlanceFact[] | null>(null);
  readonly factsHeading = input('Key facts');
  readonly people = input<readonly WidgetPerson[] | null>(null);
  readonly peopleHeading = input('People');
  readonly activity = input<readonly TimelineEntry[] | null>(null);
  /** A button under the activity that opens the page's full history; none when empty. */
  readonly historyLabel = input('');
  readonly picked = output<string>();
  readonly fullHistory = output<void>();
  protected readonly due = dueInfo;
  protected readonly dateTime = shortDateTime;
}
