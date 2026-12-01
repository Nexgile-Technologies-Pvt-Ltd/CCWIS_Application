import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import {
  DonutCardComponent,
  EmptyStateComponent,
  GreetingHeaderComponent,
  IconComponent,
  IllustrationComponent,
  KpiRowComponent,
  PageHeaderComponent,
  PriorityAlertsComponent,
  RecentActivityComponent,
  RecordHeaderComponent,
  SectionCardComponent,
  SectionMenuComponent,
  StatusChipComponent,
  StatusTilesComponent,
  UsefulLinksCardComponent,
  WeekGlanceComponent,
  WorkQueueComponent,
} from '@ccwis/design/angular';
import {
  KIT_ALERTS,
  KIT_EVENTS,
  KIT_FACTS,
  KIT_FIGURES,
  KIT_GROUPS,
  KIT_IN_PLACE_ALERTS,
  KIT_ITEMS,
  KIT_LINKS,
  KIT_RECENT,
  KIT_SLICES,
  KIT_STATUS,
  KIT_GROUPED_STEPS,
  KIT_STEPS,
  KIT_TILES,
  kitView,
  kitWeek,
} from './example-look-kit-data';
import { ExampleLookKitRolloutComponent } from './example-look-kit-rollout';

/**
 * Increment 251 (look kit, docs/design/look-kit.md): every look kit piece on the design-system
 * page with synthetic data, so reviewers see them together and the mocked axe test checks each one.
 * The headers draw their real h1, as on a module page.
 */
@Component({
  selector: 'ccwis-example-look-kit',
  imports: [
    DonutCardComponent,
    EmptyStateComponent,
    GreetingHeaderComponent,
    IconComponent,
    IllustrationComponent,
    KpiRowComponent,
    PageHeaderComponent,
    PriorityAlertsComponent,
    RecentActivityComponent,
    RecordHeaderComponent,
    SectionCardComponent,
    SectionMenuComponent,
    StatusChipComponent,
    StatusTilesComponent,
    UsefulLinksCardComponent,
    WeekGlanceComponent,
    WorkQueueComponent,
    ExampleLookKitRolloutComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section id="kit-headers" aria-labelledby="h-kit-headers">
      <h2 id="h-kit-headers">Look kit: page headers</h2>
      <ds-page-header
        title="Example module"
        subtitle="One line on what this page is for."
        [crumbs]="[{ label: 'Workspace', link: '/app/home' }, { label: 'Example module' }]"
        art="family"
      >
        <button type="button" class="ds-btn primary"><ds-icon name="add" [size]="18" /> New record</button>
      </ds-page-header>
      <ds-greeting-header name="SYN Avery Sample" [now]="now">
        <button type="button" class="ds-btn primary"><ds-icon name="add" [size]="18" /> New record</button>
      </ds-greeting-header>
    </section>

    <section id="kit-kpis" aria-labelledby="h-kit-kpis">
      <h2 id="h-kit-kpis">Look kit: KPI tiles and status tiles</h2>
      <ds-kpi-row [tiles]="tiles" selectable [selected]="tile()" (picked)="pickTile($event)" />
      <p aria-live="polite">{{ tile() ? 'Showing ' + tile() : '' }}</p>
      <ds-kpi-row fit label="Example figures" [tiles]="figures" />
      <ds-status-tiles
        class="gap"
        label="Example statuses"
        [tiles]="status"
        [selected]="statusPick()"
        (picked)="statusPick.set(statusPick() === $event ? null : $event)"
      />
    </section>

    <section id="kit-queue" aria-labelledby="h-kit-queue">
      <h2 id="h-kit-queue">Look kit: work queue</h2>
      <ds-work-queue
        heading="Example work queue"
        headingHidden
        [tabs]="queueTabs"
        tabsLabel="Example work"
        [(tab)]="queueTab"
        refreshLabel="Refresh the example work"
        [chips]="chips()"
        chipsLabel="Show in the example work queue"
        [(chip)]="chip"
        [sorts]="sorts"
        [(sort)]="sort"
        [rows]="rows()"
        [view]="view"
        [groups]="queueTab() === 'queue' ? groups : []"
        pagerLabel="Pages of the example work queue"
      />
    </section>

    <section id="kit-rail" aria-labelledby="h-kit-rail">
      <h2 id="h-kit-rail">Look kit: right-rail cards</h2>
      <div class="ds-rail-stack narrow">
        <ds-week-glance [level]="3" [days]="week()" [(offset)]="offset" note="Open work due each day." />
        <ds-donut-card [level]="3" heading="Workload summary" unit="Total tasks" [slices]="slices" />
        <ds-priority-alerts [level]="3" [alerts]="alerts" />
        <ds-priority-alerts [level]="3" [alerts]="[]" />
        <!-- Increment 256 (255's append): no link, so the alert is a button and emits chosen. -->
        <ds-priority-alerts
          [level]="3"
          heading="Alerts acted on in place"
          [alerts]="inPlaceAlerts"
          (chosen)="chosenAlert.set($event)"
        />
        <p class="ds-muted" aria-live="polite">
          {{ chosenAlert() ? 'Chosen: ' + chosenAlert() + ' (the page acts in place)' : '' }}
        </p>
        <ds-recent-activity
          [level]="3"
          heading="Recent records"
          allLabel="All records"
          allLink="/app/design-system"
          [items]="recent"
        />
        <ds-recent-activity [level]="3" variant="timeline" [items]="events" />
        <ds-useful-links [level]="3" [links]="links" />
        <ds-useful-links [level]="3" [links]="[]" />
      </div>
    </section>

    <section id="kit-record" aria-labelledby="h-kit-record">
      <h2 id="h-kit-record">Look kit: record header, steps and section band</h2>
      <ds-record-header accent="highlight" title="Record SYN-REC-0101" subtitle="Phone" [meta]="facts">
        <ng-container eyebrow>
          <ds-status-chip label="Example purpose" tone="info" />
          <ds-status-chip label="Draft" tone="neutral" />
        </ng-container>
        <button type="button" class="ds-btn accent"><ds-icon name="print" [size]="18" /> Print</button>
        <button type="button" class="ds-btn primary">
          <ds-icon name="folder_open" [size]="18" /> Open the record
        </button>
      </ds-record-header>
      <!-- Increment 256 (255's append): the media slot, a photo or avatar left of the title. -->
      <ds-record-header
        accent="highlight"
        title="Person SYN-P-000101"
        subtitle="SYN Avery Sample"
        [meta]="personFacts"
      >
        <ds-illustration media class="media-art" name="family" />
        <ng-container eyebrow><ds-status-chip label="Read-only" tone="neutral" /></ng-container>
        <button type="button" class="ds-btn accent"><ds-icon name="print" [size]="18" /> Print</button>
      </ds-record-header>
      <div class="record">
        <ds-section-menu mode="links" label="Example steps" [numbered]="true" [groups]="steps" />
        <ds-section-card heading="Details" [level]="3" banded>
          <dl class="ds-dl">
            <dt>Received</dt>
            <dd>Nov 5, 2026</dd>
            <dt>Worker</dt>
            <dd>SYN Case Worker</dd>
          </dl>
        </ds-section-card>
      </div>
      <!-- Increment 253 (kit append): numbered steps that keep their group headings (the CPS case). -->
      <ds-section-menu
        mode="links"
        label="Example grouped steps"
        [numbered]="true"
        [keepGroups]="true"
        [groups]="groupedSteps"
      />
    </section>

    <section id="kit-art" aria-labelledby="h-kit-art">
      <h2 id="h-kit-art">Look kit: illustrations and empty state</h2>
      <div class="art">
        @for (a of art; track a) {
          <figure>
            <ds-illustration [name]="a" />
            <figcaption>{{ a }}</figcaption>
          </figure>
        }
      </div>
      <ds-section-card heading="Example search" [level]="3">
        <ds-empty-state title="No records match" text="Try fewer words, or clear the filters.">
          <button type="button" class="ds-btn">Clear the filters</button>
        </ds-empty-state>
      </ds-section-card>
    </section>

    <!-- Increment 261: the appends of the module rollouts (252 to 260). -->
    <ccwis-example-look-kit-rollout />
  `,
  styles: `
    section {
      margin-bottom: var(--space-8);
    }
    .media-art {
      display: block;
      width: 4.5rem;
    }
    .narrow {
      max-width: var(--rail-w);
    }
    .gap {
      margin-top: var(--space-3);
    }
    .record {
      display: grid;
      grid-template-columns: 15rem minmax(0, 1fr);
      gap: var(--density-gap);
      align-items: start;
    }
    @media (max-width: 47.99rem) {
      .record {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    .art {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-4);
      margin-bottom: var(--space-4);
    }
    figure {
      margin: 0;
      text-align: center;
    }
    figcaption {
      color: var(--muted);
      font-size: var(--text-sm);
    }
  `,
})
export class ExampleLookKitComponent {
  /** A fixed afternoon, so the example greeting does not change with the clock. */
  protected readonly now = Date.parse('2026-11-05T15:00:00');
  protected readonly tiles = KIT_TILES;
  protected readonly figures = KIT_FIGURES;
  protected readonly status = KIT_STATUS;
  protected readonly tile = signal<string | null>(null);
  protected readonly statusPick = signal<string | null>(null);

  protected readonly queueTabs = [
    { key: 'queue', label: 'My work queue', icon: 'list' },
    { key: 'records', label: 'My records', icon: 'folder' },
  ];
  protected readonly sorts = [
    { value: 'due-asc', label: 'Due date (earliest)' },
    { value: 'due-desc', label: 'Due date (latest)' },
  ];
  protected readonly groups = KIT_GROUPS;
  protected readonly view = kitView;
  protected readonly queueTab = signal('queue');
  protected readonly chip = signal('all');
  protected readonly sort = signal('due-asc');
  private readonly open = KIT_ITEMS.filter((i) => !i.done);
  protected readonly chips = computed(() =>
    this.queueTab() === 'queue'
      ? [
          { key: 'all', label: 'All', count: this.open.length },
          { key: 'overdue', label: 'Overdue', count: this.open.filter((i) => i.days < 0).length },
        ]
      : [],
  );
  protected readonly rows = computed(() => {
    const base =
      this.queueTab() === 'records'
        ? KIT_ITEMS.slice(0, 4)
        : this.chip() === 'overdue'
          ? this.open.filter((i) => i.days < 0)
          : this.open;
    const dir = this.sort() === 'due-desc' ? -1 : 1;
    return [...base].sort((a, b) => dir * (a.days - b.days));
  });

  protected readonly offset = signal(0);
  protected readonly week = computed(() => kitWeek(this.offset()));
  protected readonly slices = KIT_SLICES;
  protected readonly alerts = KIT_ALERTS;
  /** Increment 256: the in-place alert (no link) and the key it emitted. */
  protected readonly inPlaceAlerts = KIT_IN_PLACE_ALERTS;
  protected readonly chosenAlert = signal<string | null>(null);
  protected readonly personFacts = [
    { label: 'Born', value: 'Mar 3, 2019 (7)' },
    { label: 'Person ID', value: 'SYN-P-000101' },
  ];
  protected readonly recent = KIT_RECENT;
  protected readonly events = KIT_EVENTS;
  protected readonly links = KIT_LINKS;
  protected readonly facts = KIT_FACTS;
  protected readonly steps = KIT_STEPS;
  protected readonly groupedSteps = KIT_GROUPED_STEPS;
  protected readonly art = ['family', 'documents', 'calendar', 'no-results'] as const;

  protected pickTile(key: string): void {
    this.tile.set(this.tile() === key ? null : key);
  }
}
