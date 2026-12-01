import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  BreadcrumbComponent,
  IconComponent,
  RecordHeaderComponent,
  RecordLayoutComponent,
  SectionMenuComponent,
  type SectionMenuItem,
  shortDate,
  StatusChipComponent,
  type Tone,
} from '@ccwis/design/angular';
import { UiSettings } from '../../core/ui-settings.service';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import { GlanceRailComponent } from '../../shared/glance-rail.component';
import { cycleActivity, cycleAlerts, cycleFigures, cycleReviewers } from './qa-glance';
import { jumpTo } from '../../shared/section-jump';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { CodeLabels } from '../../shared/labels';
import { CYCLE_STATUS } from './qa-cycles-page.component';
import { QaResultsComponent } from './qa-results.component';
import { type CycleReviewRow, type CycleView, reviewStatus } from './qa-types';
import { exportCycleLog } from './qa-log';

/** A review the lead can (re)assign: not yet submitted. */
const ASSIGNABLE = ['pending', 'assigned', 'returned'];

/**
 * One QA case review cycle (increments 52, 163): drawing the sample, assigning a reviewer to each
 * sampled case, each review's status and outcome, the results, closing the cycle once every review
 * is approved, and exporting the audit log.
 */
@Component({
  selector: 'ccwis-qa-cycle',
  imports: [
    FormsModule,
    RouterLink,
    AlertComponent,
    BreadcrumbComponent,
    IconComponent,
    SectionMenuComponent,
    UsefulLinksComponent,
    RecordHeaderComponent,
    StatusChipComponent,
    QaResultsComponent,
    RecordLayoutComponent,
    GlanceRailComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './qa-cycle.component.html',
  styleUrl: '../finance/finance.css',
})
export class QaCycleComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  readonly id = input.required<string>();

  protected readonly cycle = signal<CycleView | null>(null);
  protected readonly reviewers = signal<{ id: string; name: string }[]>([]);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  /** Increment 196: the right rail, from the view already loaded. */
  protected readonly glance = {
    figures: cycleFigures,
    alerts: cycleAlerts,
    people: cycleReviewers,
    activity: cycleActivity,
  };
  protected readonly jump = jumpTo;
  protected readonly ui = inject(UiSettings);
  /** Increment 260: the cycle status pill's tone. */
  protected readonly cycleTone = (s: string): Tone =>
    s === 'closed' ? 'success' : s === 'sampled' ? 'info' : 'neutral';
  /** Increment 260: the numbered section menu: the sections the cycle shows now. */
  protected readonly sections = computed<SectionMenuItem[]>(() => {
    const c = this.cycle();
    return [
      { id: 'qr-h', label: 'Sampled cases', icon: 'groups' },
      ...(c && c.status !== 'configured'
        ? [{ id: 'qres-h', label: 'Results', icon: 'insights' } as const]
        : []),
      ...(c && this.canManage() && c.status === 'sampled'
        ? [{ id: 'qc-close', label: 'Findings and closing', icon: 'check_circle' } as const]
        : []),
    ];
  });
  protected print(): void {
    window.print();
  }
  protected readonly status = reviewStatus;
  protected readonly label = (s: string) => CYCLE_STATUS[s] ?? s;
  protected readonly canManage = computed(() => this.session.can('reporting.qa-review.manage', 'use'));
  /** Q52-2: the reviewer's role reads the sampled cases while the cycle is open. */
  protected readonly canReadCases = computed(() => this.session.can('casework.case.qa-read', 'use'));
  protected readonly done = computed(
    () =>
      (this.cycle()?.reviews ?? []).filter((r) => r.status === 'approved' || r.status === 'completed').length,
  );
  protected readonly period = computed(() => {
    const c = this.cycle();
    if (!c?.periodFrom && !c?.periodTo) return 'Any time';
    return `${c.periodFrom ? shortDate(c.periodFrom) : '…'} to ${c.periodTo ? shortDate(c.periodTo) : '…'}`;
  });
  /** The reviewer chosen for each review, before Assign. */
  protected choice: Record<string, string> = {};
  protected closeNote = '';

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load('qa-outcome');
      if (this.canManage())
        this.reviewers.set(await this.api.reportingGet<{ id: string; name: string }[]>('qa/reviewers'));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      const c = await this.api.reportingGet<CycleView>(`qa/cycles/${this.id()}`);
      this.choice = Object.fromEntries(c.reviews.map((r) => [r.id, r.reviewerId ?? '']));
      this.cycle.set(c);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected assignable = (r: CycleReviewRow) =>
    this.canManage() && this.cycle()?.status === 'sampled' && ASSIGNABLE.includes(r.status);

  protected sample = () =>
    this.run(async () => {
      const c = (await this.api.reportingPost(`qa/cycles/${this.id()}/sample`)) as { poolSize: number };
      return `Sample drawn from ${c.poolSize} eligible case(s).`;
    });

  protected assign = (r: CycleReviewRow) =>
    this.run(async () => {
      await this.api.reportingPost(`qa/reviews/${r.id}/assign`, { reviewerId: this.choice[r.id] }, r.version);
      const name = this.reviewers().find((u) => u.id === this.choice[r.id])?.name ?? 'the reviewer';
      return `${r.caseNumber} assigned to ${name}.`;
    });

  protected close = () =>
    this.run(async () => {
      await this.api.reportingPost(`qa/cycles/${this.id()}/close`, { note: this.closeNote });
      return 'Cycle closed.';
    });

  protected exportLog = () =>
    this.run(async () => {
      await exportCycleLog(this.api, this.id());
      return 'Audit log exported.';
    });

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.notice.set('');
    this.busy.set(true);
    try {
      this.notice.set(await work());
      await this.load();
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
