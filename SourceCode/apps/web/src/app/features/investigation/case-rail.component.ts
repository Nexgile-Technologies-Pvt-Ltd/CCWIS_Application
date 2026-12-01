import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import {
  AlertsWidgetComponent,
  ChecklistComponent,
  dueInfo,
  DueListComponent,
  type DueListItem,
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
import type { CaseView } from '../../core/api/ccwis-api';
import { dueFigures, timerAlerts } from '../../shared/record-glance';
import { ageText, CodeLabels, personName } from '../../shared/labels';
import type { CaseTab } from './case-tabs';

const CLOSED = ['completed', 'expunged', 'cancelled', 'appeal-decided'];

/**
 * The CPS case's right rail (increment 192; product owner 2026-11-03): at-a-glance figures, alerts
 * and flags, what is due, the completion checklist, the household with roles, the assignments and
 * the activity timeline. Everything comes from the case view; the actions (Manage, Confirm, open a
 * section) are the page's, emitted unchanged.
 */
@Component({
  selector: 'ccwis-case-rail',
  imports: [
    AlertsWidgetComponent,
    ChecklistComponent,
    DueListComponent,
    KpiStripComponent,
    PeopleWidgetComponent,
    SectionCardComponent,
    TimelineComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-kpi-strip
      heading="Case at a glance"
      label="Case at a glance figures"
      [items]="figures()"
      stacked
      (picked)="open.emit($any($event))"
    />
    <ds-alerts-widget [alerts]="alerts()" />
    <ds-section-card heading="What is due" dense>
      <!-- 2026-11-06 (record mockup): the shared due list (dot, title, due words, date). -->
      <ds-due-list [items]="dueItems()" />
    </ds-section-card>
    @if (case().prerequisites.length) {
      <ds-section-card heading="Ready to complete?" dense>
        <ds-checklist [items]="case().prerequisites" (picked)="prerequisite.emit($event)" />
      </ds-section-card>
    }
    <ds-people-widget heading="Household" [people]="household()">
      <button actions type="button" class="ds-btn small" (click)="open.emit('household')">
        Manage<span class="sr-only"> the household and relationships</span>
      </button>
      <!-- CW-ASMT-006 (client): people are confirmed in Overview > Household (Manage opens it);
           the rail shows where each stands. -->
      <ng-template let-p>
        <span class="ds-muted small">{{ p.status ?? 'Not confirmed yet' }}</span>
      </ng-template>
    </ds-people-widget>
    <ds-people-widget heading="Case team" [people]="team()">
      <button actions type="button" class="ds-btn small" (click)="open.emit('assignments')">
        All<span class="sr-only"> assignments</span>
      </button>
    </ds-people-widget>
    <ds-section-card heading="Recent activity" dense>
      <ds-timeline
        label="Recent case activity"
        [entries]="timeline()"
        compact
        [filterable]="false"
        [limit]="5"
        historyLabel="See all activity"
        (fullHistory)="open.emit('history')"
      />
    </ds-section-card>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--density-gap);
    }
    .small {
      font-size: var(--text-xs);
    }
  `,
})
export class CaseRailComponent {
  private readonly codes = inject(CodeLabels);
  readonly case = input.required<CaseView>();
  readonly timeline = input.required<readonly TimelineEntry[]>();
  readonly canWork = input(false);
  readonly busy = input(false);
  readonly open = output<CaseTab>();
  /** Client report 2026-11-17: a Ready to complete? item was chosen (its key; the page opens it). */
  readonly prerequisite = output<string>();
  readonly confirm = output<string>();
  protected readonly due = dueInfo;
  protected readonly dateTime = shortDateTime;

  /** 2026-11-06 (record mockup): the due items for the shared due list (same timers, same words). */
  protected readonly dueItems = computed<DueListItem[]>(() =>
    this.case().timers.flatMap((t) => {
      const d = this.due(t.dueAt);
      return d
        ? [
            {
              key: t.key,
              title: t.label.split(' · ')[0] ?? t.label,
              label: d.label,
              tone: d.tone,
              when: `Due ${this.dateTime(t.dueAt)}`,
            },
          ]
        : [];
    }),
  );

  protected readonly figures = computed<StripItem[]>(() => {
    const c = this.case();
    const pending = c.requests.filter((r) => r.status === 'submitted').length;
    const open = !CLOSED.includes(c.status);
    return [
      ...(open ? dueFigures(c.timers) : []),
      {
        key: 'allegations',
        label: 'Allegations',
        value: c.allegations.length,
        tone: 'info',
        icon: 'report',
        action: true,
      },
      {
        key: 'requests',
        label: 'Pending requests',
        value: pending,
        tone: pending ? 'warning' : 'neutral',
        icon: 'verified_user',
        action: true,
      },
      {
        key: 'household',
        label: 'People',
        value: c.participants.length,
        tone: 'neutral',
        icon: 'people',
        action: true,
      },
      {
        key: 'contacts',
        label: 'Contacts',
        value: c.contacts.length,
        tone: 'neutral',
        icon: 'connect_without_contact',
        action: true,
      },
    ];
  });

  protected readonly alerts = computed<WidgetAlert[]>(() => {
    const c = this.case();
    const s = c.intakeSummary;
    return [
      ...(s?.dangerToWorker
        ? [
            {
              key: 'danger',
              tone: 'error' as const,
              title: 'Danger to worker',
              detail: 'Recorded on the intake',
              icon: 'security',
            },
          ]
        : []),
      ...(s?.restricted
        ? [{ key: 'restricted', tone: 'warning' as const, title: 'Restricted record', icon: 'lock' }]
        : []),
      ...(c.status === 'assigned'
        ? [{ key: 'accept', tone: 'warning' as const, title: 'Not accepted yet', icon: 'schedule' }]
        : []),
      ...(CLOSED.includes(c.status) ? [] : timerAlerts(c.timers)),
      ...(c.retention.legalHold
        ? [{ key: 'hold', tone: 'info' as const, title: 'Legal hold on documents' }]
        : []),
    ];
  });

  protected readonly household = computed<WidgetPerson[]>(() =>
    this.case().participants.map((p) => ({
      id: p.personId,
      name: personName(p.person),
      link: ['/app/persons', p.personId],
      detail: ageText(p.person?.birthDate),
      roles: p.roles.map((r) => this.codes.label('participant-role', r)),
      status: p.confirmedAt ? 'Confirmed' : undefined,
    })),
  );

  protected readonly team = computed<WidgetPerson[]>(() => {
    const c = this.case();
    return [
      { id: `w-${c.worker.id}`, name: c.worker.name, roles: ['Assigned worker'] },
      { id: `s-${c.supervisor.id}`, name: c.supervisor.name, roles: ['Supervisor'] },
      ...(c.appealWorker
        ? [{ id: `a-${c.appealWorker.id}`, name: c.appealWorker.name, roles: ['Appeal worker'] }]
        : []),
    ];
  });
}
