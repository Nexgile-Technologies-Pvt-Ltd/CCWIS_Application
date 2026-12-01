import { ChangeDetectionStrategy, Component, inject, input, type OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  RecordHeaderComponent,
  RecordLayoutComponent,
  shortDate,
  type StripItem,
  type WidgetAlert,
  type WidgetPerson,
  SectionMenuComponent,
} from '@ccwis/design/angular';
import { CLIENT_PAYMENT_SECTIONS } from '../../shared/page-menus';
import { UiSettings } from '../../core/ui-settings.service';
import { GlanceRailComponent } from '../../shared/glance-rail.component';
import { jumpTo } from '../../shared/section-jump';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import { money } from './finance-page.component';
import {
  type HistoryFilter,
  type HistoryPayment,
  historyQuery,
  PaymentHistoryTableComponent,
} from './payment-history-table.component';

interface ClientHistory {
  client: { id: string; clientId: string; name: string; birthDate: string | null };
  caseWorkers: {
    caseId: string;
    caseNumber: string;
    caseWorkerId: string | null;
    caseWorker: string | null;
    phone: string | null;
    localDepartment: string | null;
  }[];
  hidden: number;
  payments: HistoryPayment[];
}
interface Allocations {
  hidden: number;
  federalPercent: number;
  allocations: {
    key: string;
    stampingDate: string | null;
    paymentDetailId: string | null;
    paymentDate: string | null;
    structure: string | null;
    fundingSource: string;
    netCents: number;
    federalCents: number;
    stateCents: number;
  }[];
}

/**
 * Increment 187 (FD 14 images 12 and 18; FIN-PAY-18, FIN-PAY-19): a client's payment details: the
 * client header, the case workers, the payment history across payment types with its filters and
 * download, and the funding source allocation history of the board payments.
 */
@Component({
  selector: 'ccwis-client-payments',
  imports: [
    AlertComponent,
    RouterLink,
    RecordHeaderComponent,
    PaymentHistoryTableComponent,
    RecordLayoutComponent,
    GlanceRailComponent,
    SectionMenuComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let h = history();
    <nav aria-label="Breadcrumb" class="crumbs">
      <a routerLink="/app/home">Workspace</a> › <a routerLink="/app/finance">Payments</a> ›
      <span aria-current="page">Client payment details</span>
    </nav>
    <ds-record-header
      title="Client payment details"
      [subtitle]="h ? h.client.name + ' · ' + h.client.clientId : ''"
      [meta]="h ? [{ label: 'Cases you can see', value: '' + h.caseWorkers.length }] : []"
    />
    @if (problem(); as p) {
      <ds-alert type="error" heading="That did not work" [reference]="p.reference">
        <p>{{ p.message }}</p>
      </ds-alert>
    }
    @if (h) {
      <ds-record-layout railLabel="Client payments at a glance" [menu]="ui.sectionMenu()">
        <ds-section-menu
          sectionMenu
          mode="links"
          label="Client payment sections"
          [groups]="[{ items: sections }]"
          [orientation]="ui.sectionMenu()"
        />
        <ccwis-glance-rail
          rail
          label="Client payments at a glance"
          [figures]="figures(h)"
          [alerts]="alerts(h)"
          [people]="workers(h)"
          peopleHeading="Assigned case workers"
          (picked)="jump($event)"
        />
        <section class="ds-card block" aria-labelledby="cp-client">
          <header><h2 id="cp-client">Client</h2></header>
          <div class="ds-card-body">
            <dl class="ds-dl">
              <dt>Client name</dt>
              <dd>{{ h.client.name }}</dd>
              <dt>Client ID</dt>
              <dd>{{ h.client.clientId }}</dd>
              <dt>Date of birth</dt>
              <dd>{{ h.client.birthDate ? date(h.client.birthDate) : 'Not recorded' }}</dd>
            </dl>
            <div class="table-wrap" tabindex="0" role="region" aria-label="Case workers">
              <table class="grid">
                <caption>
                  Case workers
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Case ID</th>
                    <th scope="col">Case worker</th>
                    <th scope="col">Phone number</th>
                    <th scope="col">Local department</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of h.caseWorkers; track c.caseId) {
                    <tr>
                      <td>{{ c.caseNumber }}</td>
                      <td>{{ c.caseWorker ?? 'Not assigned' }}</td>
                      <td>{{ c.phone ?? 'Not recorded' }}</td>
                      <td>{{ c.localDepartment ?? '' }}</td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="4">No case you can see.</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </div>
        </section>
        <section class="ds-card block" aria-labelledby="cp-history">
          <header><h2 id="cp-history">Payment history</h2></header>
          <div class="ds-card-body">
            <ccwis-payment-history-table
              id="cp"
              caption="Payment history"
              [fileName]="'client-payments-' + h.client.clientId"
              [rows]="h.payments"
              (search)="load($event)"
            />
            @if (h.hidden) {
              <p class="hidden-note">{{ h.hidden }} payment(s) not shown (restricted or sealed case).</p>
            }
          </div>
        </section>
        @if (allocations(); as a) {
          <section class="ds-card block" aria-labelledby="cp-alloc">
            <header><h2 id="cp-alloc">Funding source allocation</h2></header>
            <div class="ds-card-body">
              <p class="ds-hint">Title IV-E federal share: {{ a.federalPercent }}% (agency setting).</p>
              <div class="table-wrap" tabindex="0" role="region" aria-label="Funding source allocation">
                <table class="grid">
                  <caption>
                    Funding source allocation
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Stamping date</th>
                      <th scope="col">Payment detail ID</th>
                      <th scope="col">Payment date</th>
                      <th scope="col">Service/placement structure</th>
                      <th scope="col">Funding source</th>
                      <th scope="col">Net amount</th>
                      <th scope="col">Federal</th>
                      <th scope="col">State and county</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of a.allocations; track r.key) {
                      <tr>
                        <td>{{ r.stampingDate ? date(r.stampingDate) : '' }}</td>
                        <td>{{ r.paymentDetailId ?? '' }}</td>
                        <td>{{ r.paymentDate ? date(r.paymentDate) : '' }}</td>
                        <td>{{ r.structure ? codes.label('placement-setting', r.structure) : '' }}</td>
                        <td>{{ codes.label('funding-source', r.fundingSource) }}</td>
                        <td>{{ money(r.netCents) }}</td>
                        <td>{{ money(r.federalCents) }}</td>
                        <td>{{ money(r.stateCents) }}</td>
                      </tr>
                    } @empty {
                      <tr>
                        <td colspan="8">No board payment.</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        }
      </ds-record-layout>
    }
  `,
  styleUrl: './finance.css',
})
export class ClientPaymentsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly personId = input.required<string>();
  protected readonly history = signal<ClientHistory | null>(null);
  protected readonly allocations = signal<Allocations | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly date = shortDate;
  protected readonly money = money;
  protected readonly ui = inject(UiSettings);
  protected readonly jump = jumpTo;
  /** Increment 196: the section menu and the right rail, from the history and allocations loaded. */
  protected readonly sections = CLIENT_PAYMENT_SECTIONS;
  protected figures(h: ClientHistory): StripItem[] {
    const a = this.allocations();
    return [
      {
        key: 'cp-history',
        label: 'Payments listed',
        value: h.payments.length,
        tone: 'neutral',
        icon: 'payments',
        action: true,
      },
      ...(a
        ? [
            {
              key: 'cp-alloc',
              label: 'Board payments allocated',
              value: a.allocations.length,
              tone: 'neutral' as const,
              icon: 'account_balance',
              hint: `${a.federalPercent}% federal`,
              action: true,
            },
          ]
        : []),
      ...(h.hidden
        ? [{ key: 'hidden', label: 'Not listed', value: h.hidden, tone: 'warning' as const, icon: 'lock' }]
        : []),
    ];
  }
  protected alerts(h: ClientHistory): WidgetAlert[] {
    return [
      ...(h.hidden
        ? [{ key: 'hidden', tone: 'info' as const, title: 'Restricted payments left out', icon: 'lock' }]
        : []),
      ...(h.caseWorkers.some((c) => !c.caseWorker)
        ? [{ key: 'nowrk', tone: 'warning' as const, title: 'A case has no case worker', icon: 'person_off' }]
        : []),
    ];
  }
  protected workers(h: ClientHistory): WidgetPerson[] {
    return h.caseWorkers
      .filter((c) => c.caseWorker)
      .map((c) => ({ id: c.caseId, name: c.caseWorker ?? '', roles: ['Case ' + c.caseNumber] }));
  }

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load(
        'finance-payment-type',
        'funding-source',
        'check-status',
        'fiscal-category',
        'placement-setting',
      );
      this.allocations.set(
        await this.api.financeGet<Allocations>(`clients/${this.personId()}/funding-allocations`),
      );
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load({ paymentType: '', from: '', to: '' });
  }

  protected async load(filter: HistoryFilter): Promise<void> {
    this.problem.set(null);
    try {
      this.history.set(
        await this.api.financeGet<ClientHistory>(
          `clients/${this.personId()}/payments?${historyQuery(filter)}`,
        ),
      );
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }
}
