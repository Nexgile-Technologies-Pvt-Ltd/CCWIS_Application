import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  type OnInit,
  signal,
  viewChild,
} from '@angular/core';
import {
  DataGridComponent,
  type GridColumn,
  type GridState,
  IconComponent,
  shortDateTime,
} from '@ccwis/design/angular';
import { CcwisApi, type CaseRow, type ReportRow, type ServiceCaseRow } from '../../core/api/ccwis-api';
import { SessionService } from '../../core/session/session.service';
import { AssignCaseDialogComponent } from '../../shared/assign-case-dialog.component';
import { CodeLabels, statusOf } from '../../shared/labels';
import {
  ASSIGN_INBOXES,
  ASSIGN_TABS,
  type AssignInbox,
  type AssignRow,
  type AssignTab,
  assignRows,
  inboxTabs,
} from './assign-case-rows';
import { cjamsTimeLeft } from './time-left';

type IntakeTab = 'pending' | 'reopen' | 'closed';
const DECIDED = new Set(['screened-in', 'screened-out']);
/** Increment 181 (REOPEN, product default): an intake the supervisor returned to the screener. */
const REOPENED = new Set(['returned']);

/**
 * Increment 157 (CJAMS supervisor dashboard, video 1 f0065 at 21m56s): INTAKE SUMMARY with the
 * PENDING REVIEW and COMPLETED / CLOSED tabs and the CJAMS columns, and ASSIGN CASE with the TO BE
 * ASSIGNED and ASSIGNED tabs; ACTION opens Assign Case (increment 145). Increment 181 (re-check
 * 1.182, 1.184): the REOPEN tab (intakes returned to the screener), the ON GOING, REVIEW and APPEAL
 * tabs with CPS cases too (assign-case-rows.ts), and the OFFENSE LOCATION, PLACEMENT STATUS and
 * SERVICE LOG STATUS columns. What goes in each new tab is a product default: the video shows them
 * empty and never opens them (open question). Increment 246 (out-of-home part B, B1): the assign
 * inbox has the ASSIGN CASE / ASSIGN SERVICE CASE / ASSIGN ADOPTION CASE tabs (each only when that
 * kind of case exists), the TO BE ASSIGNED / ASSIGNED / CLOSED sub-tabs and the B1 columns; ACTION
 * opens Route Service Case. `?inbox=service` (Case Connect's "Yes, go and assign") opens a tab.
 */
@Component({
  selector: 'ccwis-supervisor-dashboard',
  imports: [DataGridComponent, AssignCaseDialogComponent, IconComponent],
  host: { class: 'sup-cards' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card panel" aria-labelledby="intake-summary-h">
      <header><h2 id="intake-summary-h">Intake summary</h2></header>
      <div class="tabs" role="group" aria-label="Which intakes">
        <button
          type="button"
          [attr.aria-pressed]="intakeTab() === 'pending'"
          (click)="intakeTab.set('pending')"
        >
          Pending review ({{ pendingReports().length }})
        </button>
        <button type="button" [attr.aria-pressed]="intakeTab() === 'reopen'" (click)="showRecent('reopen')">
          Reopen{{ recentCount('reopen') }}
        </button>
        <button type="button" [attr.aria-pressed]="intakeTab() === 'closed'" (click)="showRecent('closed')">
          Completed / Closed{{ recentCount('closed') }}
        </button>
      </div>
      <div class="ds-card-body">
        <ds-data-grid
          caption="Intake summary"
          [columns]="intakeColumns"
          [rows]="intakeRows()"
          [state]="intakeState()"
          [filterable]="false"
          [initialPageSize]="10"
          [emptyMessage]="intakeTab() === 'pending' ? 'No intakes pending review.' : 'No intakes here.'"
        />
      </div>
    </section>
    @if (canAssign()) {
      <section class="ds-card panel" id="assign-inbox" aria-labelledby="assign-case-h">
        <header><h2 id="assign-case-h" #inboxHeading tabindex="-1">Assign case</h2></header>
        <!-- Increment 246 (B1): one tab per kind of case, then TO BE ASSIGNED / ASSIGNED / CLOSED. -->
        <div class="tabs kinds" role="group" aria-label="Which kind of case">
          @for (k of inboxes(); track k.key) {
            <button type="button" [attr.aria-pressed]="inbox() === k.key" (click)="chooseInbox(k.key)">
              {{ k.label }}
            </button>
          }
        </div>
        <!-- Mockups 2026-11-06: the three views are tiles with their counts (the same buttons). -->
        <div class="tiles" role="group" aria-label="Which cases">
          @for (t of assignTabs; track t.key) {
            <button
              type="button"
              [class]="'tile tone-' + tileTone[t.key]"
              [attr.aria-label]="
                assignState() === 'ready' ? t.label + ' (' + inTab(t.key).length + ')' : null
              "
              [attr.aria-pressed]="assignTab() === t.key"
              (click)="assignTab.set(t.key)"
            >
              <span class="lbl"><ds-icon [name]="tileIcon[t.key]" [size]="18" />{{ t.label }}</span>
              @if (assignState() === 'ready') {
                <span class="num"
                  ><span class="sr-only"> (</span>{{ inTab(t.key).length
                  }}<span class="sr-only">)</span></span
                >
              }
            </button>
          }
        </div>
        @if (message(); as m) {
          <p class="ds-muted message" role="status">{{ m }}</p>
        }
        <div class="ds-card-body">
          <ds-data-grid
            [caption]="inboxLabel()"
            [columns]="assignColumns()"
            [rows]="inTab(assignTab())"
            [state]="assignState()"
            [filterable]="false"
            [initialPageSize]="10"
            emptyMessage="No cases here."
          />
        </div>
      </section>
      <ccwis-assign-case-dialog [afterApproval]="false" (done)="assigned($event)" />
    }
  `,
  styleUrl: './supervisor-dashboard.component.css',
})
export class SupervisorDashboardComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly codes = inject(CodeLabels);
  private readonly session = inject(SessionService);
  /** The reports waiting for a screening decision, loaded by the workspace. */
  readonly pendingReports = input<readonly ReportRow[]>([]);
  private readonly dialog = viewChild(AssignCaseDialogComponent);

  protected readonly intakeTab = signal<IntakeTab>('pending');
  /** Recent intakes (the REOPEN and COMPLETED / CLOSED tabs), read when one of those tabs is opened. */
  private readonly recent = signal<ReportRow[] | null>(null);
  protected readonly intakeRows = computed(() => {
    const tab = this.intakeTab();
    if (tab === 'pending') return this.pendingReports();
    const states = tab === 'reopen' ? REOPENED : DECIDED;
    return (this.recent() ?? []).filter((r) => states.has(r.status));
  });
  protected readonly intakeState = computed<GridState>(() =>
    this.intakeTab() !== 'pending' && this.recent() === null ? 'loading' : 'ready',
  );
  protected readonly canAssign = computed(() => this.session.can('casework.case.assign', 'use'));
  /** Increment 246: the inbox tab to open (`?inbox=`, from Case Connect's "Yes, go and assign"). */
  readonly openInbox = input<string | undefined>(undefined);
  private readonly inboxHeading = viewChild<ElementRef<HTMLElement>>('inboxHeading');
  private readonly chosenInbox = signal<AssignInbox | null>(null);
  private readonly cpsReadable = computed(() => this.session.can('investigation.case.read', 'read'));
  protected readonly inboxes = computed(() => inboxTabs(this.rows(), this.cpsReadable()));
  /** The chosen tab while it is shown; else the requested one; else the first. */
  protected readonly inbox = computed<AssignInbox>(() => {
    const shown = this.inboxes().map((t) => t.key);
    const wanted = [this.chosenInbox(), this.openInbox() as AssignInbox | undefined];
    return wanted.find((k): k is AssignInbox => Boolean(k) && shown.includes(k!)) ?? shown[0] ?? 'service';
  });
  protected readonly inboxLabel = computed(
    () => ASSIGN_INBOXES.find((t) => t.key === this.inbox())?.label ?? 'Assign case',
  );
  protected readonly assignTab = signal<AssignTab>('to-be-assigned');
  protected readonly assignTabs = ASSIGN_TABS;
  /** Mockups 2026-11-06: each view's tile tone and icon (the words carry the meaning). */
  protected readonly tileTone: Record<AssignTab, string> = {
    'to-be-assigned': 'warning',
    assigned: 'info',
    closed: 'success',
  };
  protected readonly tileIcon: Record<AssignTab, string> = {
    'to-be-assigned': 'hourglass_empty',
    assigned: 'people',
    closed: 'check_circle',
  };
  /** " (n)" on the Reopen and Completed / Closed tabs once their intakes are read; nothing before. */
  protected recentCount(tab: Exclude<IntakeTab, 'pending'>): string {
    const recent = this.recent();
    if (recent === null) return '';
    const states = tab === 'reopen' ? REOPENED : DECIDED;
    return ` (${recent.filter((r) => states.has(r.status)).length})`;
  }
  private readonly rows = signal<AssignRow[]>([]);
  protected readonly assignState = signal<GridState>('loading');
  protected readonly message = signal('');
  protected inTab(tab: AssignTab): AssignRow[] {
    const inbox = this.inbox();
    return this.rows().filter((r) => r.inbox === inbox && r.tab === tab);
  }

  protected chooseInbox(key: AssignInbox): void {
    this.chosenInbox.set(key);
    this.assignTab.set('to-be-assigned');
  }

  /** The dialog's message (assigned, or waits with the supervisor), then the lists again. */
  protected assigned(message: string): void {
    this.message.set(message);
    void this.reloadCases();
  }

  protected readonly intakeColumns: GridColumn<ReportRow>[] = [
    {
      key: 'n',
      label: 'Intake number',
      value: (r) => r.reportNumber,
      link: (r) => `/app/intake/reports/${r.id}`,
    },
    { key: 'by', label: 'Submitted by', value: (r) => r.screener },
    // CJAMS LEGAL GUARDIAN: the product records the intake's head of household (open question).
    { key: 'g', label: 'Legal guardian', value: (r) => r.headOfHousehold ?? '' },
    { key: 'sum', label: 'Intake summary', value: (r) => r.summary ?? '' },
    {
      key: 'r',
      label: 'Received date & time',
      value: (r) => shortDateTime(r.receivedAt),
      sortValue: (r) => r.receivedAt,
    },
    {
      key: 's',
      label: 'Submitted date & time',
      value: (r) => (r.submittedAt ? shortDateTime(r.submittedAt) : 'NA'),
      sortValue: (r) => r.submittedAt ?? '',
    },
    {
      key: 'tl',
      label: 'Time left',
      value: (r) => cjamsTimeLeft(r.status, r.decisionDueAt ?? null, Date.now()),
      sortValue: (r) => r.decisionDueAt ?? '9999',
    },
    { key: 'p', label: 'Prior', value: (r) => (r.priorReports ? 'Yes' : 'No') },
  ];

  private label(v: { table: string | null; value: string }): string {
    return (v.table ? this.codes.label(v.table, v.value) : v.value) || '—';
  }

  /** Increment 246 (B1): the columns; the first names the kind of case (a CPS case has a case ID). */
  protected readonly assignColumns = computed<GridColumn<AssignRow>[]>(() => [
    {
      key: 'n',
      label: this.inbox() === 'case' ? 'Case ID' : 'Service case ID',
      value: (c) => c.caseNumber,
      link: (c) => c.link,
    },
    { key: 'h', label: 'Head of household', value: (c) => c.headOfHousehold },
    { key: 't', label: 'Type', value: (c) => c.type },
    { key: 'pa', label: 'Program area', value: (c) => this.label(c.programArea) },
    { key: 'sp', label: 'Sub program area', value: (c) => this.label(c.subProgramArea) },
    { key: 's', label: 'Status', value: (c) => statusOf(c.status).label },
    {
      key: 'a',
      label: 'Action',
      value: () => 'Assign',
      action: {
        label: () => 'Assign',
        ariaLabel: (c) => `Assign case ${c.caseNumber}`,
        // A closed case is no longer routed.
        disabled: (c) => c.tab === 'closed',
        run: (c) => void this.dialog()?.open(c.kind, c.id),
      },
    },
  ]);

  ngOnInit(): void {
    void this.codes.load('program-area', 'sub-program-area').catch(() => undefined);
    void this.reloadCases();
  }

  protected async showRecent(tab: Exclude<IntakeTab, 'pending'>): Promise<void> {
    this.intakeTab.set(tab);
    if (this.recent() !== null) return;
    this.recent.set(await this.api.reports('recent').catch(() => []));
  }

  protected async reloadCases(): Promise<void> {
    if (!this.canAssign()) return;
    this.assignState.set('loading');
    // Increment 181 (1.184): the team list already holds the cases to be assigned (the API's
    // to-be-assigned scope is a part of it), so one service list, not two.
    // Increment 199: a list that fails is an error, not zero cases (no counts are shown then).
    let failed = false;
    const fail = <T>(): T[] => {
      failed = true;
      return [];
    };
    const [team, cps] = await Promise.all([
      this.api.serviceCases('team').catch(() => fail<ServiceCaseRow>()),
      this.session.can('investigation.case.read', 'read')
        ? this.api.cases('team').catch(() => fail<CaseRow>())
        : Promise.resolve([] as CaseRow[]),
    ]);
    this.rows.set(assignRows(team, cps));
    this.assignState.set(failed ? 'error' : 'ready');
    this.land();
  }

  /** Increment 246: arriving with `?inbox=`, the inbox comes into view and takes focus once. */
  private landed = false;
  private land(): void {
    if (this.landed || !this.openInbox()) return;
    this.landed = true;
    setTimeout(() => {
      const h = this.inboxHeading()?.nativeElement;
      h?.scrollIntoView({ block: 'start' });
      h?.focus({ preventScroll: true });
    });
  }
}
