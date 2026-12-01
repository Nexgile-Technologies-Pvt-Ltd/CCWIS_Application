import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import {
  ActionBarComponent,
  AlertsWidgetComponent,
  type CheckItem,
  ChecklistComponent,
  DashboardGridComponent,
  DueStripComponent,
  FormRailComponent,
  FormRendererComponent,
  type FormUploadRequest,
  KpiStripComponent,
  PeopleWidgetComponent,
  RecordHeaderComponent,
  RecordLayoutComponent,
  SectionCardComponent,
  type SectionMenuGroup,
  SectionMenuComponent,
  SparklineComponent,
  StatTileComponent,
  StatusChipComponent,
  type StripItem,
  TimelineComponent,
  type TimelineEntry,
  type WidgetAlert,
  type WidgetPerson,
} from '@ccwis/design/angular';
import {
  EXAMPLE_CONTEXT,
  EXAMPLE_FOLLOW_UPS,
  EXAMPLE_FORM,
  EXAMPLE_OPTIONS,
  EXAMPLE_TRAIL,
} from './example-stepper-form';
import { CansSummarySheetComponent } from '../../shared/cans-summary-sheet.component';
import { EXAMPLE_CANS_ANSWERS, EXAMPLE_CANS_FORM, exampleCansLabel } from './example-cans-summary';
import { ApprovalTrailComponent, ApprovalTrailGridComponent } from '../../shared/approval-trail.component';
import { EXAMPLE_APPROVAL_TRAIL, EXAMPLE_TRAIL_SUBJECT } from './example-approval-trail';
import { ExampleLookKitComponent } from './example-look-kit';

const PEOPLE: WidgetPerson[] = [
  { id: 'SYN-P1', name: 'SYN Avery Sample', roles: ['Alleged victim'], detail: '7 yrs', status: 'Confirmed' },
  { id: 'SYN-P2', name: 'SYN Jordan Sample', roles: ['Caregiver', 'Alleged maltreator'], detail: '34 yrs' },
];
const ALERTS: WidgetAlert[] = [
  { key: 'a1', tone: 'error', title: 'Danger to worker', detail: 'Visit in pairs' },
  { key: 'a2', tone: 'warning', title: 'Restricted record' },
  { key: 'a3', tone: 'info', title: 'Interpreter needed', detail: 'Spanish' },
];
const STRIP: StripItem[] = [
  { key: 'due', label: 'Due this week', value: 3, tone: 'warning', icon: 'schedule', hint: 'next Nov 4' },
  { key: 'over', label: 'Overdue', value: 1, tone: 'error', icon: 'error', action: true },
  { key: 'safety', label: 'Safety', value: 'Safe', tone: 'success', icon: 'security' },
  { key: 'appr', label: 'Pending approvals', value: 0, tone: 'info', icon: 'verified_user' },
];
/** Increment 200: the section menu with groups, icons and each kind of status mark. */
const MENU: SectionMenuGroup[] = [
  {
    label: 'Overview',
    items: [
      { id: 'ds-section-card', label: 'Summary', icon: 'info', marks: { done: true } },
      {
        id: 'ds-people-widget',
        label: 'Household',
        icon: 'people',
        marks: { count: 2, countOf: ['person', 'people'] },
      },
    ],
  },
  {
    label: 'Activity',
    items: [
      { id: 'ds-timeline', label: 'Timeline', icon: 'history', marks: { overdue: true } },
      { id: 'ds-kpi-strip', label: 'Figures', icon: 'insights', marks: { missing: true } },
    ],
  },
];
const EVENTS: TimelineEntry[] = [
  {
    at: '2026-10-01T14:00:00Z',
    title: 'Report received',
    detail: 'Phone',
    category: 'Intake',
    icon: 'phone',
    tone: 'info',
  },
  {
    at: '2026-10-02T09:30:00Z',
    title: 'Screened in',
    detail: '',
    category: 'Approvals',
    icon: 'check_circle',
    tone: 'success',
  },
  {
    at: '2026-10-03T16:10:00Z',
    title: 'Contact recorded',
    detail: 'Home visit',
    category: 'Contacts',
    icon: 'people',
    tone: 'info',
  },
];

/**
 * The design-system reference page (increment 192, docs/design/ux-redesign-2026-11.md): every new
 * layout and widget with synthetic data, so reviewers see them together and the mocked axe test
 * checks each one. Not in the menu; open /app/design-system.
 */
@Component({
  selector: 'ccwis-design-system',
  imports: [
    ActionBarComponent,
    AlertsWidgetComponent,
    DashboardGridComponent,
    DueStripComponent,
    KpiStripComponent,
    PeopleWidgetComponent,
    RecordHeaderComponent,
    RecordLayoutComponent,
    SectionCardComponent,
    SectionMenuComponent,
    SparklineComponent,
    StatTileComponent,
    StatusChipComponent,
    TimelineComponent,
    FormRendererComponent,
    FormRailComponent,
    CansSummarySheetComponent,
    ChecklistComponent,
    ApprovalTrailComponent,
    ApprovalTrailGridComponent,
    ExampleLookKitComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // A gallery of sample forms, not a workflow: no sticky Save row or form helper (FormAssistService).
  host: { 'data-assist': 'off' },
  template: `
    <h1>Design system</h1>
    <p class="ds-muted">Record and dashboard building blocks (synthetic data only).</p>

    <!-- Increment 251: the look kit (docs/design/look-kit.md), every piece with synthetic data. -->
    <ccwis-example-look-kit />

    <section id="ds-record-layout" aria-labelledby="h-layout">
      <h2 id="h-layout">Record page layout</h2>
      <ds-record-header title="SYN Avery Sample" subtitle="Case SYN-CASE-0001" [meta]="meta">
        <ng-container eyebrow><ds-status-chip label="Open" tone="info" /></ng-container>
        <button type="button" class="ds-btn primary">Record contact</button>
      </ds-record-header>
      <ds-record-layout railLabel="Case at a glance">
        <ds-section-menu sectionMenu mode="links" label="Example sections" [groups]="menu" />
        <ds-section-card heading="Summary" [level]="3">
          <p>The section content sits in the middle.</p>
        </ds-section-card>
        <div rail>
          <ds-kpi-strip label="Example at a glance" [items]="strip" stacked />
        </div>
      </ds-record-layout>
    </section>

    <section id="ds-kpi-strip" aria-labelledby="h-strip">
      <h2 id="h-strip">KPI strip</h2>
      <ds-kpi-strip label="Example record figures" [items]="strip" (picked)="picked.set($event)" />
      <p aria-live="polite">{{ picked() ? 'Chosen: ' + picked() : '' }}</p>
    </section>

    <section id="ds-timeline" aria-labelledby="h-timeline">
      <h2 id="h-timeline">Activity timeline (rail)</h2>
      <div class="narrow">
        <ds-timeline
          label="Example activity"
          [entries]="events"
          compact
          [limit]="2"
          historyLabel="Open the full history"
        />
      </div>
    </section>

    <section id="ds-people-widget" aria-labelledby="h-people" class="narrow">
      <h2 id="h-people">People widget</h2>
      <ds-people-widget heading="Household" [level]="3" [people]="people">
        <button actions type="button" class="ds-btn small">
          Manage<span class="sr-only"> the household</span>
        </button>
      </ds-people-widget>
    </section>

    <section id="ds-alerts-widget" aria-labelledby="h-alerts" class="narrow">
      <h2 id="h-alerts">Alerts widget</h2>
      <ds-alerts-widget [level]="3" [alerts]="alerts" />
    </section>

    <section id="ds-section-card" aria-labelledby="h-card">
      <h2 id="h-card">Section card</h2>
      <ds-section-card heading="Allegations" [level]="3" [count]="2" collapsible>
        <button actions type="button" class="ds-btn small">
          Add<span class="sr-only"> an allegation</span>
        </button>
        <p>Collapsible content.</p>
      </ds-section-card>
    </section>

    <section id="ds-dashboard-grid" aria-labelledby="h-dash">
      <h2 id="h-dash">Dashboard grid, due strip and sparkline</h2>
      <ds-dashboard-grid railLabel="Example trends">
        <div kpis class="tiles">
          <ds-stat-tile label="Overdue" [value]="1" tone="error" icon="error" context="Act on these first" />
          <ds-stat-tile
            label="Due today"
            [value]="2"
            tone="warning"
            icon="schedule"
            context="Before tonight"
          />
        </div>
        <ds-section-card heading="Next up" [level]="3"><p>The work queue.</p></ds-section-card>
        <div rail>
          <ds-section-card heading="This week" [level]="3" dense>
            <ds-due-strip [due]="due" [overdue]="1" from="2026-11-02" [span]="5" />
          </ds-section-card>
          <ds-section-card heading="Trend" [level]="3" dense>
            <ds-sparkline label="Reports" [values]="[2, 4, 3, 6, 5, 7]" caption="Per day, last 6 days" />
          </ds-section-card>
        </div>
      </ds-dashboard-grid>
    </section>

    <!-- Increment 203: the stepper form example with its form rail. -->
    <section id="ds-form-stepper" aria-labelledby="h-stepper">
      <h2 id="h-stepper">Stepper form with form rail (example)</h2>
      <ds-record-layout railLabel="Form at a glance" menu="horizontal">
        <ds-form-renderer
          #ex
          [definition]="exampleForm"
          [options]="exampleOptions"
          [context]="exampleContext"
          submitLabel="Submit for approval"
          (stepSaved)="formEvent.set('Draft saved from step ' + $event.section)"
          (submitted)="formEvent.set('Submitted for approval')"
          (upload)="attach($event)"
        />
        <p aria-live="polite">{{ formEvent() }}</p>
        <div rail>
          <ds-form-rail
            [model]="ex.rail()"
            [followUps]="followUps"
            [trail]="trail"
            (jump)="ex.jumpTo($event)"
          />
        </div>
      </ds-record-layout>
    </section>

    <!-- Increment 212: the CANS Summary Sheet (shared read-only view) with a synthetic rated form. -->
    <section id="ds-cans-summary" aria-labelledby="h-cans-summary">
      <h2 id="h-cans-summary">CANS Summary Sheet (example)</h2>
      <ccwis-cans-summary-sheet [definition]="cansForm" [answers]="cansAnswers" [label]="cansLabel" />
    </section>

    <!-- Increment 244: the checklist's due states (out-of-home requirement checklists). -->
    <section id="ds-checklist-due" aria-labelledby="h-check-due">
      <h2 id="h-check-due">Checklist with due states</h2>
      <div class="narrow">
        <ds-checklist [items]="dueChecks" (picked)="checkPicked.set($event)" />
      </div>
      <p aria-live="polite">{{ checkPicked() ? 'Opened ' + checkPicked() : '' }}</p>
    </section>

    <!-- Increment 231 (OOH-D-32): the approval trail of one record (shared; 228 and 229 embed it). -->
    <section id="ds-approval-trail" aria-labelledby="h-approval-trail">
      <h2 id="h-approval-trail">Approval trail (example)</h2>
      <ccwis-approval-trail-grid caption="Example approval trail" [rows]="approvalTrail" />
      <h3>Loaded from the server</h3>
      <p class="ds-muted">
        The server decides who reads a trail; this synthetic placement does not exist, so it is refused.
      </p>
      <ccwis-approval-trail
        subjectType="casework.placement"
        [subjectId]="trailSubject"
        caption="Example loaded approval trail"
      />
    </section>

    <section id="ds-action-bar" aria-labelledby="h-bar">
      <h2 id="h-bar">Sticky action bar</h2>
      <ds-action-bar label="Example form actions" status="2 changes not saved">
        <button type="button" class="ds-btn">Save draft</button>
        <button type="button" class="ds-btn primary">Submit for approval</button>
      </ds-action-bar>
    </section>
  `,
  styles: `
    section {
      margin-bottom: var(--space-8);
    }
    .narrow {
      max-width: var(--rail-w);
    }
    .tiles {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
      gap: var(--space-3);
    }
  `,
})
export class DesignSystemComponent {
  protected readonly meta = [
    { label: 'Worker', value: 'SYN Case Worker' },
    { label: 'Opened', value: 'Oct 1, 2026' },
  ];
  protected readonly strip = STRIP;
  protected readonly menu = MENU;
  protected readonly events = EVENTS;
  protected readonly people = PEOPLE;
  protected readonly alerts = ALERTS;
  protected readonly due = [
    { date: '2026-11-02', count: 2 },
    { date: '2026-11-04', count: 1 },
  ];
  protected readonly picked = signal('');
  protected readonly checkPicked = signal('');
  /** Increment 244: one item per due state, synthetic. */
  protected readonly dueChecks: CheckItem[] = [
    { label: 'Petition', met: true, detail: 'SYN petition · Oct 1, 2026', state: 'done' },
    {
      label: 'Court order',
      met: false,
      detail: '',
      state: 'overdue',
      due: 'Was due Oct 31, 2026 · 5 days overdue',
      key: 'court',
    },
    {
      label: 'Safety assessment',
      met: false,
      detail: '',
      state: 'due-soon',
      due: 'Due Nov 7, 2026 · in 2 days',
      key: 'assessments',
    },
    { label: 'Service plan', met: false, detail: '', state: 'due', due: 'Due Nov 30, 2026 · in 25 days' },
    { label: 'New school', met: false, detail: 'Applies from age 5.', state: 'not-applicable' },
    {
      label: '5-day physical',
      met: false,
      detail: 'The product does not record this yet.',
      state: 'not-tracked',
    },
    {
      label: 'Health information',
      met: false,
      detail: 'You do not have access to these records.',
      state: 'no-access',
    },
  ];
  protected readonly exampleForm = EXAMPLE_FORM;
  protected readonly exampleOptions = EXAMPLE_OPTIONS;
  protected readonly exampleContext = EXAMPLE_CONTEXT;
  protected readonly followUps = EXAMPLE_FOLLOW_UPS;
  protected readonly trail = EXAMPLE_TRAIL;
  protected readonly formEvent = signal('');
  protected readonly cansForm = EXAMPLE_CANS_FORM;
  protected readonly cansAnswers = EXAMPLE_CANS_ANSWERS;
  protected readonly cansLabel = exampleCansLabel;
  protected readonly approvalTrail = EXAMPLE_APPROVAL_TRAIL;
  protected readonly trailSubject = EXAMPLE_TRAIL_SUBJECT;

  /** The example host "stores" the file at once and attaches a synthetic document id. */
  protected attach(request: FormUploadRequest): void {
    request.attach(`SYN-DOC-${request.document.key}`, `${request.document.key}.pdf`);
    this.formEvent.set(`Uploaded ${request.document.label}`);
  }
}
