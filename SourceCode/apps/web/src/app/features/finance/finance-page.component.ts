import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  DashboardGridComponent,
  DataGridComponent,
  IconComponent,
  KpiGridComponent,
  KpiRowComponent,
  type KpiRowTile,
  PageHeaderComponent,
  type PriorityAlert,
  shortDate,
} from '@ccwis/design/angular';
import { DOCUMENT } from '@angular/common';
import { alertWhen, count, jumpTo, recentOf, tileSlices } from './finance-look';
import { ListRailComponent } from './list-rail.component';
import { runColumns, VALIDATION_TILES, validationColumns } from './finance-grids';
import { CcwisApi, type PaymentRunRow, type ValidationRow } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday } from '../../core/session/session.service';
import { SessionService } from '../../core/session/session.service';

const VALIDATION: Record<string, { label: string; tone: 'info' | 'success' | 'error' }> = {
  pending: { label: 'To validate', tone: 'info' },
  validated: { label: 'Validated', tone: 'success' },
  exception: { label: 'Exception', tone: 'error' },
};

/** Labels of the payment run workflow states (finance.payment-run). */
export const RUN_STATUS: Record<string, string> = {
  draft: 'Draft',
  submitted: 'Waiting for the fiscal supervisor',
  returned: 'Returned for changes',
  approved: 'Approved (final)',
  cancelled: 'Cancelled',
};

/** Run types and their names (increment 46: vendor runs). */
export const RUN_TYPE: Record<string, string> = {
  maintenance: 'Maintenance',
  subsidy: 'Subsidy (guardianship and adoption)',
  vendor: 'Vendor (purchase authorizations)',
  ancillary: 'Ancillary (provider expenses)',
};

export const money = (cents: number) =>
  (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

/** This month in the agency's time zone, `YYYY-MM`. */
const thisMonth = (): string => agencyToday().slice(0, 7);

/**
 * Payments (FD 14; increment 14): workers validate their placement months; finance generates the
 * month's validations, builds the maintenance run and sends it to the fiscal supervisor.
 */
@Component({
  selector: 'ccwis-finance-page',
  imports: [
    IconComponent,
    FormsModule,
    RouterLink,
    AlertComponent,
    PageHeaderComponent,
    KpiGridComponent,
    DataGridComponent,
    DashboardGridComponent,
    KpiRowComponent,
    ListRailComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './finance-page.component.html',
  styleUrl: './finance.css',
})
export class FinancePageComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly validations = signal<ValidationRow[]>([]);
  protected readonly runs = signal<PaymentRunRow[]>([]);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly money = money;
  protected readonly runType = (t: string) => RUN_TYPE[t] ?? t;
  protected readonly runStatus = (s: string) => RUN_STATUS[s] ?? s;
  protected readonly status = (s: string) => VALIDATION[s] ?? { label: s, tone: 'info' as const };
  protected month = thisMonth();

  protected readonly isFinance = computed(
    () =>
      this.session.can('finance.payment.use', 'use') || this.session.can('finance.payment.approve', 'use'),
  );
  protected readonly canBuild = computed(() => this.session.can('finance.payment.use', 'use'));
  protected readonly canValidate = computed(() => this.session.can('finance.validation.use', 'use'));
  /** Increment 82: the lists on the shared grid, with KPI tiles over the validations. */
  protected readonly validationTiles = VALIDATION_TILES;
  protected readonly statusLabel = (v: ValidationRow) => this.status(v.status).label;
  protected readonly validationColumns = computed(() =>
    validationColumns(
      (s) => this.status(s).label,
      this.canValidate() && !this.isFinance() ? (v) => void this.validate(v) : null,
      () => this.busy(),
    ),
  );
  protected readonly runColumns = runColumns(this.runType, this.runStatus, money);
  /** Increment 259 (look kit): the lists loaded, so their figures are real (a failure is not zero). */
  protected readonly loaded = signal(false);
  /** Counts only; the amounts stay in the runs grid. */
  protected readonly figures = computed((): KpiRowTile[] => {
    const v = this.validations();
    const runs = this.runs();
    return [
      { key: 'months', label: 'Placement months', value: v.length, tone: 'neutral', icon: 'calendar_today' },
      {
        key: 'days',
        label: 'Placement days',
        value: v.reduce((n, x) => n + x.days, 0),
        tone: 'info',
        icon: 'event',
      },
      ...(this.isFinance()
        ? [
            {
              key: 'runs',
              label: 'Payment runs',
              value: runs.length,
              tone: 'neutral' as const,
              icon: 'list',
            },
            {
              key: 'waiting',
              label: 'Runs with the fiscal supervisor',
              value: runs.filter((r) => r.status === 'submitted').length,
              tone: 'warning' as const,
              icon: 'hourglass_empty',
            },
          ]
        : []),
    ];
  });
  protected readonly slices = computed(() => tileSlices(this.validations(), this.validationTiles));
  protected readonly alerts = computed((): PriorityAlert[] => {
    const returned = this.runs().filter((r) => r.status === 'returned');
    return [
      ...alertWhen(
        this.validations().filter((v) => v.status === 'exception').length,
        'exceptions',
        'Placement months with exceptions',
        (n) => `${count(n, 'placement month')} of ${this.month} need attention.`,
      ),
      ...(this.canBuild() && returned[0]
        ? alertWhen(
            returned.length,
            'returned',
            'Runs returned for changes',
            (n) => `${count(n, 'run')} sent back by the fiscal supervisor.`,
            { link: ['/app/finance/runs', returned[0].id] },
          )
        : []),
    ];
  });
  protected readonly recent = computed(() =>
    recentOf(this.runs(), {
      key: (r) => r.id,
      title: (r) => `${this.runType(r.type)} run, ${r.periodMonth.slice(0, 7)}`,
      at: (r) => r.createdAt,
      detail: (r) => `${this.runStatus(r.status)} · created ${shortDate(r.createdAt)}`,
      link: (r) => ['/app/finance/runs', r.id],
    }),
  );
  private readonly doc = inject(DOCUMENT);
  protected jump(): void {
    jumpTo(this.doc, 'val-h');
  }
  protected readonly runStatusOf = (r: PaymentRunRow) => this.runStatus(r.status);

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  /** Increment 185: each load's number; only the latest one shows (the month chosen last wins). */
  private loads = 0;
  protected async load(): Promise<void> {
    const seq = ++this.loads;
    try {
      const rows = await this.api.validations(this.month, this.isFinance() ? 'all' : 'mine');
      if (seq !== this.loads) return;
      this.validations.set(rows);
      if (!this.isFinance()) {
        this.loaded.set(true);
        return;
      }
      const runs = await this.api.paymentRuns();
      if (seq === this.loads) {
        this.runs.set(runs);
        this.loaded.set(true);
      }
    } catch (err) {
      if (seq === this.loads) this.problem.set(toProblem(err));
    }
  }

  protected generate = () =>
    this.run(async () => {
      const r = (await this.api.financePost('validations/generate', { month: this.month })) as {
        created: number;
      };
      return `${r.created} placement month${r.created === 1 ? '' : 's'} added for validation.`;
    });
  protected validate = (v: ValidationRow) =>
    this.run(async () => {
      const r = (await this.api.financePost(`validations/${v.id}/validate`)) as { status: string };
      return r.status === 'validated'
        ? `${v.childName}: month validated.`
        : `${v.childName}: exceptions found.`;
    });
  /** Increment 273: guardianship and adoption subsidies from approved rate periods. */
  protected createSubsidyRun = () =>
    this.run(async () => {
      await this.api.financePost('runs', { month: this.month, type: 'subsidy' });
      return 'Subsidy run created.';
    });
  protected createVendorRun = () =>
    this.run(async () => {
      await this.api.financePost('runs', { month: this.month, type: 'vendor' });
      return 'Vendor run created.';
    });
  protected createAncillaryRun = () =>
    this.run(async () => {
      await this.api.financePost('runs', { month: this.month, type: 'ancillary' });
      return 'Ancillary run created.';
    });
  protected createRun = () =>
    this.run(async () => {
      await this.api.financePost('runs', { month: this.month });
      return 'Payment run created.';
    });

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.notice.set('');
    this.busy.set(true);
    try {
      const message = await work();
      // Confirm at once; the lists reload after (they grow with the agency's history).
      this.notice.set(message);
      await this.load();
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
