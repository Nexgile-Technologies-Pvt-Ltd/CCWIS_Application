import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  type OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  AlertComponent,
  ConfirmDialogComponent,
  DashboardGridComponent,
  type GridColumn,
  type GridState,
  IconComponent,
  KpiGridComponent,
  KpiRowComponent,
  StatusTilesComponent,
} from '@ccwis/design/angular';
import { type ApprovalRow, CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { LivingArrangementApi } from '../../core/api/living-arrangement-api';
import { agencyToday } from '../../core/session/session.service';
import {
  approvalKind,
  historyColumns,
  INBOX_TABS as TABS,
  inInboxTab,
  type InboxTab,
  inboxColumns,
  productColumns,
} from './approval-columns';
import * as decisionWords from './approval-decision';
import {
  approvalKpis,
  approvalTiles,
  caseConnectTarget,
  decideAction,
  isQueueTab,
  kindChips,
  queueOrder,
  returnAction,
  searchApprovals,
  statusTiles,
} from './approval-queue';
import { type ApprovalTableAction, ApprovalTableComponent } from './approval-table.component';
import { ApprovalsRailComponent } from './approvals-rail.component';
import { InboxTabsComponent, type InboxTabView } from './inbox-tabs.component';
import { CaseConnectDialogComponent } from '../investigation/case-connect-dialog.component';
import { PlacementReviewComponent } from './placement-review.component';
import { WorkPageHeaderComponent } from './work-page-header.component';

/** Increment 257: moved to approval-queue.ts (its spec imports it from here). */
export { caseConnectTarget };

/** Increment 202: the tabs shown even when empty. */
const ALWAYS: readonly InboxTab[] = ['all', 'case', 'assessment', 'history'];

/**
 * One approval queue (prototype redesign team view; D1-1). Approvals resolve from the record; you
 * cannot approve what you submitted (PR3). Screening decisions open the report for the full decision.
 * Increment 82–83: KPI tiles (overdue, due today, awaiting you, your submissions) over the shared
 * grid, with Approve, Return and Decide as row actions.
 * Increment 94 (CJAMS supervisor inbox): tabs by `work.inbox-groups` (cases, assessments, finance,
 * other), the event description and who submitted it, a filter by assigned supervisor, and
 * "All approval records" (decisions of the last 90 days).
 * Increment 257 (look kit rollout): the page header drawing, KPI tiles (per queue group, overdue,
 * assigned to me), the tabs over a card, All and Other as the kit work queue grouped Overdue /
 * Coming up with status and due pills (Cases, Assessments and Finance keep the grid and their
 * 156/238/249 columns), and the rail (approvals-rail.component.ts).
 * Mockups 2026-11-06: the shield header, a fifth KPI (Your submissions), the Removal tab, the
 * filter row (assigned to, search, More filters with the status tiles and kind chips, Reset) and
 * All, Removal and Other as a table (approval-table.component.ts) with the decision button and a
 * "More actions" menu (Return or Reject). Every filter, tab, column value and action stays.
 */
@Component({
  selector: 'ccwis-approvals',
  imports: [
    WorkPageHeaderComponent,
    AlertComponent,
    ApprovalTableComponent,
    ConfirmDialogComponent,
    IconComponent,
    KpiGridComponent,
    KpiRowComponent,
    StatusTilesComponent,
    FormsModule,
    DashboardGridComponent,
    ApprovalsRailComponent,
    InboxTabsComponent,
    CaseConnectDialogComponent,
    RouterLink,
    PlacementReviewComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './approvals.component.html',
  styleUrl: './approvals.component.css',
})
export class ApprovalsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly living = inject(LivingArrangementApi);
  private readonly router = inject(Router);
  private readonly dialog = viewChild.required(ConfirmDialogComponent);
  private readonly connectDialog = viewChild.required(CaseConnectDialogComponent);
  private readonly review = viewChild.required(PlacementReviewComponent);
  private readonly table = viewChild(ApprovalTableComponent);
  protected readonly rows = signal<ApprovalRow[]>([]);
  protected readonly state = signal<GridState>('loading');
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  /** Increment 229 (OOH-D-47): the approval message and where to check it. */
  protected readonly outcome = signal<{
    message: string;
    link: { path: string; query?: Readonly<Record<string, string>> } | null;
  } | null>(null);
  protected pending: ApprovalRow | null = null;
  protected pendingDecision: 'approve' | 'return' = 'approve';
  protected note = '';
  /** Increment 249: the decision words per kind, and the missing-comment message. */
  protected readonly words = decisionWords;
  protected readonly commentMissing = signal<string | null>(null);
  protected readonly checkComment = (): boolean => {
    const problem = this.pending
      ? decisionWords.commentProblem(this.pending, this.pendingDecision, this.note)
      : null;
    this.commentMissing.set(problem);
    if (problem) document.getElementById('ap-note')?.focus();
    return !problem;
  };
  protected readonly tab = signal<InboxTab>('all');
  protected readonly who = signal('');
  protected readonly history = signal<ApprovalRow[]>([]);
  protected readonly historyState = signal<GridState>('loading');
  private historyLoaded = false;

  /**
   * Tab counts (increment 199: none until the queue loads, and the rail waits too: not 0 on a failure).
   * Increment 202 (A-12): Cases, Assessments and All approval records are always there; Finance and
   * Other only when they hold items.
   */
  protected readonly tabs = computed<InboxTabView[]>(() =>
    TABS.map(([key, label, icon]) => ({
      key,
      label,
      icon,
      count:
        key === 'history' || this.state() !== 'ready'
          ? null
          : this.rows().filter((r) => inInboxTab(key, r)).length,
    })).filter((t) => ALWAYS.includes(t.key) || t.count),
  );
  protected readonly inTab = computed(() => this.rows().filter((r) => inInboxTab(this.tab(), r)));
  /** Supervisors items are assigned to, for the filter. */
  protected readonly supervisors = computed(() => {
    const seen = new Map<string, string>();
    for (const r of [...this.rows(), ...this.history()])
      if (r.assignedTo && r.assignedToName) seen.set(r.assignedTo, r.assignedToName);
    return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  });
  protected readonly filtered = (rows: readonly ApprovalRow[]) => {
    const w = this.who();
    return w === '' ? rows : rows.filter((r) => (w === 'me' ? r.assignedToMe : r.assignedTo === w));
  };

  protected readonly kind = approvalKind;
  private readonly today = agencyToday();
  /** Increments 82-83: the status tiles ("Approvals summary"), the same on the grid and the queue. */
  protected readonly tiles = approvalTiles(this.today);
  /** Increment 257: the KPI tiles over every pending decision (all tabs, any assignee). */
  protected readonly kpis = computed(() => approvalKpis(this.rows(), Date.now()));
  /** Increment 257: All and Other are the work queue; the other tabs keep their grid columns. */
  protected readonly queueTab = computed(() => isQueueTab(this.tab()));
  protected readonly search = signal('');
  protected readonly tile = signal<string | null>(null);
  /** Mockups 2026-11-06: the status tiles and the kind chips sit under "More filters". */
  protected readonly moreOpen = signal(false);
  protected readonly narrowed = computed(() => this.tile() !== null || this.shownChip() !== 'all');
  /** The queue's rows: the tab, the assignee filter and the search; the tiles count those. */
  private readonly searched = computed(() => searchApprovals(this.filtered(this.inTab()), this.search()));
  protected readonly summary = computed(() => statusTiles(this.tiles, this.searched()));
  private readonly tiled = computed(() => {
    const t = this.tiles.find((x) => x.key === this.tile());
    return t ? this.searched().filter(t.match) : this.searched();
  });
  /** The kind chips (as the grid's status buttons): All, then each kind with its count. */
  protected readonly kindChip = signal('all');
  protected readonly chips = computed(() => kindChips(this.tiled()));
  /** A kind no longer waiting (its last item decided) shows every kind again. */
  protected readonly shownChip = computed(() =>
    this.chips().some((c) => c.key === this.kindChip()) ? this.kindChip() : 'all',
  );
  protected readonly queue = computed(() => {
    const k = this.shownChip();
    return queueOrder(k === 'all' ? this.tiled() : this.tiled().filter((a) => this.kind(a) === k));
  });

  /** Reset: anyone, no search, no tile or kind, and the table's own order and first page. */
  protected reset(): void {
    this.who.set('');
    this.search.set('');
    this.tile.set(null);
    this.kindChip.set('all');
    this.table()?.reset();
  }
  /**
   * Increment 156: the CJAMS columns on the Cases and Assessments tabs; 238: the B13 columns on
   * Finance. Increment 249: which tab shows which columns is data (`TAB_COLUMNS`).
   */
  protected readonly tabColumns = computed<GridColumn<ApprovalRow>[]>(() => {
    const tab = this.tab();
    return tab === 'history' ? [] : inboxColumns(tab, this.columns, this.actionColumns, this.kind);
  });
  private readonly columns = productColumns(this.kind);
  private readonly actionColumns: GridColumn<ApprovalRow>[] = [
    {
      key: 'approve',
      label: 'Decision',
      value: () => '',
      action: {
        label: (a) => decideAction(a).label,
        ariaLabel: (a) => decideAction(a).name,
        run: (a) => this.approve(a),
        disabled: (a) => a.ownSubmission,
      },
    },
    {
      key: 'return',
      label: 'Return or reject',
      value: () => '',
      action: {
        // Increment 249 (Q-A4): "Reject" or "Return to worker" where the video names it.
        label: (a) => returnAction(a).label,
        ariaLabel: (a) => returnAction(a).name,
        run: (a) => this.ask(a, 'return'),
        disabled: (a) => returnAction(a).disabled,
      },
    },
  ];

  protected readonly historyColumns = historyColumns(this.kind);

  /** A table row's decision button or its Return/Reject, as the grid's row actions. */
  protected act(e: ApprovalTableAction): void {
    const a = this.rows().find((r) => r.id === e.row);
    if (!a || a.ownSubmission) return;
    if (e.action === 'decide') this.approve(a);
    else if (!returnAction(a).disabled) this.ask(a, 'return');
  }

  async ngOnInit(): Promise<void> {
    await this.load();
    // Increment 257: the rail's Recent decisions; a failure only hides that card.
    void this.loadHistory(true);
  }

  protected async show(key: InboxTab): Promise<void> {
    this.tab.set(key);
    if (key === 'history' && !this.historyLoaded) await this.loadHistory();
  }

  private async loadHistory(quiet = false): Promise<void> {
    try {
      this.history.set(await this.api.approvalHistory());
      this.historyLoaded = true;
      this.historyState.set('ready');
    } catch (err) {
      if (!quiet) this.problem.set(toProblem(err));
      this.historyState.set('error');
    }
  }

  private approve(a: ApprovalRow): void {
    if (a.kind === 'intake.screening') {
      void this.router.navigateByUrl(a.link);
      return;
    }
    const connect = caseConnectTarget(a.link);
    if (connect) void this.connectDialog().openDecision(connect.caseId, connect.requestId);
    else this.ask(a, 'approve');
  }

  protected connected(message: string): void {
    this.notice.set(message);
  }

  protected async reload(): Promise<void> {
    await this.load();
    if (this.historyLoaded) await this.loadHistory();
  }

  protected ask(a: ApprovalRow, decision: 'approve' | 'return'): void {
    // Increment 243 (OOH-31): a placement (or its exit, change or void) is decided in its review.
    if (a.subjectType === 'casework.placement' && a.subjectId) return void this.review().open(a, decision);
    this.pending = a;
    this.pendingDecision = decision;
    this.note = '';
    this.commentMissing.set(null);
    this.dialog().open();
  }

  protected async decide(): Promise<void> {
    const a = this.pending;
    if (!a) return;
    this.problem.set(null);
    this.outcome.set(null);
    try {
      const result = await this.living.decide(a, this.pendingDecision, this.note.trim() || undefined);
      // Increment 249: the kind's toast word for word ("Child removal approved successfully").
      this.notice.set(decisionWords.decisionToast(a, this.pendingDecision, result));
      if (result?.message) this.outcome.set({ message: result.message, link: result.link ?? null });
      await this.load();
      if (this.historyLoaded) await this.loadHistory();
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  private async load(): Promise<void> {
    try {
      this.rows.set(await this.api.approvals());
      this.state.set('ready');
    } catch (err) {
      this.problem.set(toProblem(err));
      this.state.set('error');
    }
  }
}
