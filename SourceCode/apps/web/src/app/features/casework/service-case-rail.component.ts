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
  shortDate,
  type StripItem,
  TimelineComponent,
  type TimelineEntry,
  type WidgetAlert,
  type WidgetPerson,
} from '@ccwis/design/angular';
import type { ServiceCaseView } from '../../core/api/ccwis-api';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import { dueFigures, timerAlerts } from '../../shared/record-glance';
import { ageText, CodeLabels, personName } from '../../shared/labels';
import type { CaseHeader } from './case-header';
import { OohRailComponent } from './ooh-rail.component';

/**
 * The service case's right rail (increment 192; product owner 2026-11-03): at-a-glance figures,
 * alerts and flags, what is due, the closure checklist, the people with their roles, the
 * assignments and the recent activity. It reads the case view only; `open` asks the page to show
 * a section (the person actions stay in the Overview's Persons section).
 * Increment 254 (look kit rollout): status pills from the kit (`ds-pill`) and the agency's useful
 * links (hidden when none). No week at a glance here: its "Previous week" and "Next week" buttons
 * would share a name with the section forms' Previous and Next buttons. Increment 261 renamed them
 * ("Show the week before", "Show the week after"), so the week could come back here.
 */
@Component({
  selector: 'ccwis-service-case-rail',
  imports: [
    AlertsWidgetComponent,
    ChecklistComponent,
    DueListComponent,
    KpiStripComponent,
    PeopleWidgetComponent,
    SectionCardComponent,
    TimelineComponent,
    OohRailComponent,
    UsefulLinksComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-kpi-strip
      heading="Case at a glance"
      label="Case at a glance figures"
      [items]="figures()"
      stacked
      (picked)="open.emit($event)"
    />
    <ds-alerts-widget [alerts]="alerts()" />
    <!-- Increment 244: the out-of-home rail, while a child on the case is in out-of-home care. -->
    <ccwis-ooh-rail [case]="case()" (open)="open.emit($event)" />
    <ds-section-card heading="What is due" dense>
      <ds-due-list [items]="dueItems()" />
    </ds-section-card>
    @if (case().closureChecks.length) {
      <ds-section-card heading="Ready to close?" dense>
        <ds-checklist [items]="case().closureChecks" (picked)="check.emit($event)" />
      </ds-section-card>
    }
    <ds-people-widget heading="People on the case" [people]="people()">
      <button actions type="button" class="ds-btn small" (click)="open.emit('overview')">
        Manage<span class="sr-only"> the persons on the case</span>
      </button>
    </ds-people-widget>
    <ds-people-widget heading="Case team" [people]="team()" />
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
    <ccwis-useful-links />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--density-gap);
    }
    /* Phase 2 (page balance) moved to the shared mechanism in the unified pass (D4): the page sets
       ds-record-layout stickyRail, so on wide screens the rail is one window tall, sticks beside
       the section and scrolls on its own with an edge shade; every panel stays, in the same order.
       One column (below 64rem) keeps the stacked rail below the content. */
  `,
})
export class ServiceCaseRailComponent {
  private readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly header = input.required<CaseHeader>();
  readonly timeline = input.required<readonly TimelineEntry[]>();
  readonly open = output<string>();
  /** Client report 2026-11-17: a Ready to close? item was chosen (its key; the page opens it). */
  readonly check = output<string>();
  protected readonly due = dueInfo;
  protected readonly date = shortDate;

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
              when: `Due ${this.date(t.dueAt)}`,
            },
          ]
        : [];
    }),
  );

  protected readonly figures = computed<StripItem[]>(() => {
    const c = this.case();
    // Increment 199: no figure when the view carries no decisions (rather than 0).
    const pending = c.decisions?.filter((d) => d.status === 'pending').length;
    return [
      ...(c.closedAt ? [] : dueFigures(c.timers)),
      ...(pending === undefined
        ? []
        : [
            {
              key: 'history',
              label: 'Pending approvals',
              value: pending,
              tone: pending ? 'warning' : 'neutral',
              icon: 'verified_user',
              action: true,
            } as const,
          ]),
      {
        key: 'overview',
        label: 'People',
        value: c.members.length,
        tone: 'neutral',
        icon: 'people',
        action: true,
      },
    ];
  });

  protected readonly alerts = computed<WidgetAlert[]>(() => {
    const c = this.case();
    const s = c.intakeSummary;
    const missing = c.members.filter((m) => m.missingIdentifiers?.length).length;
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
      ...(c.sealed
        ? [{ key: 'sealed', tone: 'warning' as const, title: 'Read-only: sealed', icon: 'lock' }]
        : []),
      ...(s?.restricted
        ? [{ key: 'restricted', tone: 'warning' as const, title: 'Restricted record', icon: 'lock' }]
        : []),
      ...(c.icwa
        ? [
            {
              key: 'icwa',
              tone: 'info' as const,
              title: 'ICWA applies',
              detail: 'Reason to know for a child',
            },
          ]
        : []),
      ...(c.senMembers?.length
        ? [
            {
              key: 'sen',
              tone: 'warning' as const,
              title: 'Substance-exposed newborn',
              detail: `${c.senMembers.length} child(ren)`,
            },
          ]
        : []),
      ...(missing
        ? [
            {
              key: 'ids',
              tone: 'warning' as const,
              title: 'Missing identifiers',
              detail: `${missing} person(s)`,
              icon: 'warning',
            },
          ]
        : []),
      ...(!c.worker && !c.closedAt
        ? [{ key: 'unassigned', tone: 'warning' as const, title: 'No family worker assigned' }]
        : []),
      ...(c.closedAt ? [] : timerAlerts(c.timers)),
    ];
  });

  protected readonly people = computed<WidgetPerson[]>(() =>
    this.case().members.map((m) => ({
      id: m.personId,
      name: personName(m.person),
      link: ['/app/persons', m.personId],
      detail: ageText(m.person?.birthDate),
      roles: m.roles.map((r) => this.codes.label('case-member-role', r)),
      status: m.confirmedAt ? 'Confirmed' : undefined,
    })),
  );

  protected readonly team = computed<WidgetPerson[]>(() => {
    const c = this.case();
    const h = this.header();
    const row = (id: string, name: string, role: string): WidgetPerson[] =>
      name ? [{ id, name, roles: [role] }] : [];
    return [
      ...row('family', c.worker?.name ?? '', 'Family worker'),
      ...row('supervisor', c.supervisor.name, 'Supervisor'),
      ...row('child', h.childWorker, 'Child worker'),
      ...row('admin', h.administrativeWorker, 'Administrative worker'),
      ...(h.reviewer && h.reviewer !== c.supervisor.name ? row('reviewer', h.reviewer, 'Reviewer') : []),
    ];
  });
}
