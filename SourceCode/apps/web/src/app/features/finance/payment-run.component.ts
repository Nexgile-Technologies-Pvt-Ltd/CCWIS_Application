import { ChangeDetectionStrategy, Component, inject, input, type OnInit, signal } from '@angular/core';
import {
  AlertComponent,
  BadgeComponent,
  BreadcrumbComponent,
  DataGridComponent,
  IconComponent,
  RecordHeaderComponent,
  RecordLayoutComponent,
  SectionMenuComponent,
  shortDate,
  StatusChipComponent,
} from '@ccwis/design/angular';
import { GlanceRailComponent } from '../../shared/glance-rail.component';
import { RUN_TONE } from './finance-grids';
import { runAlerts, runFigures, runMenu } from './run-glance';
import { CcwisApi, type PaymentRunView } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { CodeLabels } from '../../shared/labels';
import { money, RUN_STATUS } from './finance-page.component';
import { runGrids } from './run-grids';
import { RunReceivablesComponent } from './run-receivables.component';

const RUN_LABEL: Record<string, string> = {
  maintenance: 'Maintenance',
  subsidy: 'Subsidy',
  vendor: 'Vendor',
  ancillary: 'Ancillary',
};

/** One maintenance payment run (FD 14; increment 14): payments, totals by fund, send or cancel. */
@Component({
  selector: 'ccwis-payment-run',
  imports: [
    AlertComponent,
    BadgeComponent,
    BreadcrumbComponent,
    IconComponent,
    SectionMenuComponent,
    StatusChipComponent,
    RecordHeaderComponent,
    RunReceivablesComponent,
    DataGridComponent,
    RecordLayoutComponent,
    GlanceRailComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (run(); as r) {
      <!-- Increment 259 (look kit): the breadcrumb, then the header card with the orange accent. -->
      <ds-breadcrumb
        [crumbs]="[
          { label: 'Workspace', link: '/app/home' },
          { label: 'Payments', link: '/app/finance' },
          { label: r.periodMonth.slice(0, 7) },
        ]"
      />
      <ds-record-header
        accent="highlight"
        [title]="runLabel(r.type) + ' run ' + r.periodMonth.slice(0, 7)"
        [subtitle]="runStatus(r.status)"
        [meta]="[
          { label: 'Payments', value: '' + r.paymentCount },
          { label: 'Total', value: money(r.totalCents) },
          { label: 'Title IV-E', value: money(r.iveCents) },
          { label: 'State and county', value: money(gross(r) - r.iveCents) },
          { label: 'Receivables offset', value: money(r.offsetCents ?? 0) },
          { label: 'Receivables raised', value: money(r.receivableCents ?? 0) },
        ]"
      >
        <ng-container eyebrow>
          <ds-badge tone="info">{{ runLabel(r.type) }}</ds-badge>
          <ds-status-chip [label]="runStatus(r.status)" [tone]="tone(r.status)" />
        </ng-container>
        <button type="button" class="ds-btn accent no-print" (click)="print()">
          <ds-icon name="print" [size]="18" /> Print
        </button>
        @if (canBuild() && (r.status === 'draft' || r.status === 'returned')) {
          <button
            type="button"
            class="ds-btn primary"
            (click)="act('submit', 'Run sent to the fiscal supervisor.')"
            [disabled]="busy()"
          >
            Send to the fiscal supervisor
          </button>
          <button type="button" class="ds-btn" (click)="act('cancel', 'Run cancelled.')" [disabled]="busy()">
            Cancel the run
          </button>
        }
      </ds-record-header>
      <!-- Increment 196: the run, with the at-a-glance rail on the right. -->
      <ds-record-layout stickyRail railLabel="Run at a glance">
        <!-- Increment 259: the numbered section menu; every section shows, the menu moves to it. -->
        <ds-section-menu sectionMenu mode="links" label="Run sections" [numbered]="true" [groups]="menu(r)" />
        <ccwis-glance-rail rail label="Run at a glance" [figures]="figures(r)" [alerts]="alerts(r)" />
        @if (hiddenNote(r); as note) {
          <p class="hidden-note">{{ note }}</p>
        }
        <div aria-live="polite">
          @if (notice()) {
            <ds-alert type="success">{{ notice() }}</ds-alert>
          }
        </div>
        @if (problem(); as p) {
          <ds-alert type="error" heading="That did not work" [reference]="p.reference"
            ><p>{{ p.message }}</p></ds-alert
          >
        }
        @if (r.receivables; as rr) {
          <ccwis-run-receivables [receivables]="rr" />
        }
        @if (r.type === 'vendor') {
          <section class="ds-card ds-banded block" aria-labelledby="vp-h">
            <header><h2 id="vp-h">Vendor payments</h2></header>
            <div class="ds-card-body">
              <ds-data-grid
                caption="Vendor payments"
                [columns]="grids.vendor"
                [rows]="r.vendorPayments ?? []"
                [exportable]="true"
                emptyMessage="No approved vendor invoice is waiting for payment."
              />
            </div>
          </section>
        } @else if (r.type === 'ancillary') {
          <section class="ds-card ds-banded block" aria-labelledby="anc-h">
            <header><h2 id="anc-h">Ancillary payments</h2></header>
            <div class="ds-card-body">
              <ds-data-grid
                caption="Ancillary payments"
                [columns]="grids.ancillary"
                [rows]="r.ancillaryPayments ?? []"
                [exportable]="true"
                emptyMessage="No approved provider expense is waiting for payment."
              />
            </div>
          </section>
          @if (r.ancillaryAdjustments?.length) {
            <section class="ds-card ds-banded block" aria-labelledby="adj-h">
              <header><h2 id="adj-h">Adjustments</h2></header>
              <div class="ds-card-body">
                <ds-data-grid
                  caption="Adjustments"
                  [columns]="grids.ancillaryAdjustments"
                  [rows]="r.ancillaryAdjustments ?? []"
                  [exportable]="true"
                  emptyMessage="No adjustments."
                />
              </div>
            </section>
          }
        } @else if (r.type === 'subsidy') {
          <section class="ds-card ds-banded block" aria-labelledby="sp-h">
            <header><h2 id="sp-h">Subsidy payments</h2></header>
            <div class="ds-card-body">
              <ds-data-grid
                caption="Subsidy payments"
                [columns]="grids.subsidy"
                [rows]="r.subsidyPayments ?? []"
                [exportable]="true"
                emptyMessage="No approved rate period is due for this month."
              />
            </div>
          </section>
        } @else {
          <section class="ds-card ds-banded block" aria-labelledby="pay-h">
            <header><h2 id="pay-h">Payments</h2></header>
            <div class="ds-card-body">
              <ds-data-grid
                caption="Payments"
                [columns]="grids.maintenance"
                [rows]="r.payments"
                [exportable]="true"
                emptyMessage="No validated placement months in this run."
              />
            </div>
          </section>
          @if (r.maintenanceAdjustments?.length) {
            <section class="ds-card ds-banded block" aria-labelledby="madj-h">
              <header><h2 id="madj-h">Adjustments of earlier payments</h2></header>
              <div class="ds-card-body">
                <ds-data-grid
                  caption="Adjustments of earlier payments"
                  [columns]="grids.maintenanceAdjustments"
                  [rows]="r.maintenanceAdjustments ?? []"
                  [exportable]="true"
                  emptyMessage="No adjustments."
                />
              </div>
            </section>
          }
        }
      </ds-record-layout>
    }
  `,
  styleUrl: './finance.css',
})
export class PaymentRunComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  readonly id = input.required<string>();
  protected readonly run = signal<PaymentRunView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  /** Increment 82: the run's lists on the shared grid. */
  protected readonly grids = runGrids((t, k) => this.codes.label(t, k), money);
  protected readonly date = shortDate;
  protected readonly money = money;
  /** Increment 196: the right rail. */
  protected readonly figures = runFigures;
  protected readonly alerts = runAlerts;
  /** Increment 259 (look kit): the section menu, the status tone and Print. */
  protected readonly menu = runMenu;
  protected readonly tone = (s: string) => RUN_TONE[s] ?? 'neutral';
  protected print(): void {
    window.print();
  }
  /** What the run pays before receivables: the cash total plus offsets, less raised shortfalls. */
  protected readonly gross = (r: PaymentRunView) =>
    r.totalCents + (r.offsetCents ?? 0) - (r.receivableCents ?? 0);
  protected readonly runLabel = (t: string) => RUN_LABEL[t] ?? t;
  protected readonly runStatus = (s: string) => RUN_STATUS[s] ?? s;
  protected readonly canBuild = () => this.session.can('finance.payment.use', 'use');
  /** Increment 141: the header totals include rows this user may not see; say how many, nothing more. */
  protected readonly hiddenNote = (r: PaymentRunView) => {
    const h = r.hidden;
    if (!h || h.payments + h.other === 0) return '';
    const parts = [
      ...(h.payments ? [`${h.payments} ${h.payments === 1 ? 'payment' : 'payments'}`] : []),
      ...(h.other
        ? [`${h.other} ${h.other === 1 ? 'adjustment or receivable' : 'adjustments or receivables'}`]
        : []),
    ];
    return `${parts.join(' and ')} not shown (restricted or sealed case).`;
  };

  async ngOnInit(): Promise<void> {
    await Promise.all([
      this.load(),
      this.codes.load('funding-source', 'ancillary-payment-type', 'adjustment-reason'),
    ]);
  }

  private async load(): Promise<void> {
    try {
      this.run.set(await this.api.paymentRun(this.id()));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected async act(action: 'submit' | 'cancel', message: string): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      await this.api.financePost(`runs/${this.id()}/transitions/${action}`);
      await this.load();
      this.notice.set(message);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
