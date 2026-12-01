import { ChangeDetectionStrategy, Component, inject, input, type OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  RecordHeaderComponent,
  RecordLayoutComponent,
  shortDate,
  type StripItem,
  type WidgetAlert,
  SectionMenuComponent,
} from '@ccwis/design/angular';
import { PROVIDER_PAYMENT_SECTIONS } from '../../shared/page-menus';
import { UiSettings } from '../../core/ui-settings.service';
import { type GlanceFact, GlanceRailComponent } from '../../shared/glance-rail.component';
import { jumpTo } from '../../shared/section-jump';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import { money } from './finance-page.component';
import { type PayeeVendor, TaxIdComponent } from './payables-parts';
import {
  type HistoryFilter,
  type HistoryPayment,
  historyQuery,
  PaymentHistoryTableComponent,
} from './payment-history-table.component';

interface ProviderHistory {
  provider: { id: string; externalId: string; name: string; payee: PayeeVendor | null };
  hidden: number;
  summary: {
    paymentNumber: string;
    paymentType: string;
    paymentDate: string | null;
    count: number;
    totalCents: number;
  }[];
  payments: HistoryPayment[];
}

/**
 * Increment 187 (FD 14 image 2 PROVIDER PAYMENT HISTORY; FIN-PAY-21): what the agency paid a
 * provider, summed per Payment ID, and every payment line with the history filters and download.
 */
@Component({
  selector: 'ccwis-provider-payments',
  imports: [
    AlertComponent,
    RouterLink,
    RecordHeaderComponent,
    PaymentHistoryTableComponent,
    TaxIdComponent,
    RecordLayoutComponent,
    GlanceRailComponent,
    SectionMenuComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let h = history();
    <nav aria-label="Breadcrumb" class="crumbs">
      <a routerLink="/app/home">Workspace</a> › <a routerLink="/app/finance/receivables">Receivables</a> ›
      <a [routerLink]="'/app/finance/receivables/providers/' + providerRefId()">Account</a> ›
      <span aria-current="page">Provider payment history</span>
    </nav>
    <ds-record-header
      title="Provider payment history"
      [subtitle]="h ? h.provider.externalId + ' · ' + h.provider.name : ''"
    />
    @if (problem(); as p) {
      <ds-alert type="error" heading="That did not work" [reference]="p.reference">
        <p>{{ p.message }}</p>
      </ds-alert>
    }
    @if (h) {
      <ds-record-layout railLabel="Provider payments at a glance" [menu]="ui.sectionMenu()">
        <ds-section-menu
          sectionMenu
          mode="links"
          label="Payment history sections"
          [groups]="[{ items: sections }]"
          [orientation]="ui.sectionMenu()"
        />
        <ccwis-glance-rail
          rail
          label="Provider payments at a glance"
          [figures]="figures(h)"
          [alerts]="h.hidden ? hiddenAlert : []"
          [facts]="facts(h)"
          factsHeading="Latest payment"
          (picked)="jump($event)"
        />
        <section class="ds-card block" aria-labelledby="pp-sum">
          <header><h2 id="pp-sum">Summary</h2></header>
          <div class="ds-card-body">
            <dl class="ds-dl">
              <dt>Provider ID</dt>
              <dd>{{ h.provider.externalId }}</dd>
              <dt>Tax ID</dt>
              <dd><ccwis-tax-id [payee]="h.provider.payee" [name]="h.provider.name" /></dd>
            </dl>
            <div class="table-wrap" tabindex="0" role="region" aria-label="Payments by Payment ID">
              <table class="grid">
                <caption>
                  Payments by Payment ID
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Payment ID</th>
                    <th scope="col">Payment type</th>
                    <th scope="col">Payment date</th>
                    <th scope="col">Lines</th>
                    <th scope="col">Total amount</th>
                  </tr>
                </thead>
                <tbody>
                  @for (s of h.summary; track s.paymentNumber) {
                    <tr>
                      <td>{{ s.paymentNumber }}</td>
                      <td>{{ codes.label('finance-payment-type', s.paymentType) }}</td>
                      <td>{{ s.paymentDate ? date(s.paymentDate) : '' }}</td>
                      <td>{{ s.count }}</td>
                      <td>{{ money(s.totalCents) }}</td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="5">No numbered payment.</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </div>
        </section>
        <section class="ds-card block" aria-labelledby="pp-detail">
          <header><h2 id="pp-detail">Detail</h2></header>
          <div class="ds-card-body">
            <ccwis-payment-history-table
              id="pp"
              caption="Provider payments"
              [fileName]="'provider-payments-' + h.provider.externalId"
              [rows]="h.payments"
              (search)="load($event)"
            />
            @if (h.hidden) {
              <p class="hidden-note">{{ h.hidden }} payment(s) not shown (restricted or sealed case).</p>
            }
          </div>
        </section>
      </ds-record-layout>
    }
  `,
  styleUrl: './finance.css',
})
export class ProviderPaymentsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly providerRefId = input.required<string>();
  protected readonly history = signal<ProviderHistory | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly date = shortDate;
  protected readonly money = money;
  protected readonly ui = inject(UiSettings);
  protected readonly jump = jumpTo;
  /** Increment 196: the section menu and the right rail, from the history loaded. */
  protected readonly sections = PROVIDER_PAYMENT_SECTIONS;
  protected readonly hiddenAlert: WidgetAlert[] = [
    { key: 'hidden', tone: 'info', title: 'Restricted payments left out', icon: 'lock' },
  ];
  protected figures(h: ProviderHistory): StripItem[] {
    return [
      {
        key: 'pp-sum',
        label: 'Payment IDs',
        value: h.summary.length,
        tone: 'neutral',
        icon: 'tag',
        action: true,
      },
      {
        key: 'pp-detail',
        label: 'Payment lines',
        value: h.payments.length,
        tone: 'neutral',
        icon: 'receipt_long',
        action: true,
      },
      ...(h.hidden
        ? [{ key: 'hidden', label: 'Not listed', value: h.hidden, tone: 'warning' as const, icon: 'lock' }]
        : []),
    ];
  }
  protected facts(h: ProviderHistory): GlanceFact[] | null {
    const last = [...h.summary]
      .filter((s) => s.paymentDate)
      .sort((a, b) => (b.paymentDate ?? '').localeCompare(a.paymentDate ?? ''))[0];
    return last
      ? [
          { label: 'Paid on', value: this.date(last.paymentDate ?? '') },
          { label: 'Kind', value: this.codes.label('finance-payment-type', last.paymentType) },
        ]
      : null;
  }

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load('finance-payment-type', 'check-status', 'fiscal-category');
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load({ paymentType: '', from: '', to: '' });
  }

  protected async load(filter: HistoryFilter): Promise<void> {
    this.problem.set(null);
    try {
      this.history.set(
        await this.api.financeGet<ProviderHistory>(
          `providers/${this.providerRefId()}/payments?${historyQuery(filter)}`,
        ),
      );
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }
}
