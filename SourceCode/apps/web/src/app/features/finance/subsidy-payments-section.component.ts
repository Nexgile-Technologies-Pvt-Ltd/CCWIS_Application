import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnDestroy,
  type OnInit,
  signal,
} from '@angular/core';
import {
  AlertComponent,
  DataGridComponent,
  type GridColumn,
  IconComponent,
  shortDate,
} from '@ccwis/design/angular';
import { CcwisApi, type CaseSubsidyPayment, type CaseSubsidyPayments } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import type { ServiceCaseView } from '../../core/api/ccwis-api';
import { CodeLabels } from '../../shared/labels';
import { dollars, monthName, PROGRAM_LABEL } from './subsidy-payments-glance';
import { SubsidyPaymentsGlance } from './subsidy-payments-glance.service';

const STATUS: Record<string, string> = { paid: 'Paid', pending: 'In a payment run' };

/**
 * Increment 273 (ADP4-39): the case's Payments section. Child details (name, age, gender, person ID)
 * and the payment history of the guardianship and adoption subsidies: Payment ID, Payment Detail ID,
 * payment date, type, status, service start and end, amount. Read only; the case page's right rail
 * shows the last payment, next payment month, current rate and suspension status.
 */
@Component({
  selector: 'ccwis-subsidy-payments-section',
  imports: [AlertComponent, DataGridComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (problem(); as p) {
      <ds-alert type="error" heading="The payments could not be loaded" [reference]="p.reference">{{
        p.message
      }}</ds-alert>
    }
    @if (view(); as v) {
      @if (v.children.length) {
        <section class="ds-card ds-banded block" aria-labelledby="sp-child-h">
          <header><h2 id="sp-child-h">Child details</h2></header>
          <div class="ds-card-body">
            <div class="ds-detail-groups">
              @for (c of v.children; track c.personId) {
                <section class="ds-detail-group">
                  <h3><ds-icon name="person" [size]="20" />{{ c.name }}</h3>
                  <dl class="ds-dl">
                    <dt>Age</dt>
                    <dd>{{ c.age === null ? 'Not recorded' : c.age + ' years' }}</dd>
                    <dt>Gender</dt>
                    <dd>{{ c.sex ? codes.label('sex', c.sex) : 'Not recorded' }}</dd>
                    <dt>Person ID</dt>
                    <dd>{{ c.personNumber }}</dd>
                    @for (a of agreementsOf(c.personId); track a.id) {
                      <dt>{{ programLabel(a.program) }}</dt>
                      <dd>
                        {{ a.startOn ? 'From ' + date(a.startOn) : 'No start date' }}
                        {{ a.endOn ? ' to ' + date(a.endOn) : '' }}
                      </dd>
                    }
                  </dl>
                </section>
              }
            </div>
          </div>
        </section>
      }
      <section class="ds-card ds-banded block" aria-labelledby="sp-h">
        <header><h2 id="sp-h">Payment history</h2></header>
        <div class="ds-card-body">
          <ds-data-grid
            caption="Subsidy payment history"
            [columns]="columns"
            [rows]="v.payments"
            [status]="statusOf"
            [exportable]="true"
            emptyMessage="No subsidy payments for this case yet."
          />
        </div>
      </section>
    } @else if (!problem()) {
      <p class="ds-muted" aria-live="polite">Loading the payments…</p>
    }
  `,
})
export class SubsidyPaymentsSectionComponent implements OnInit, OnDestroy {
  private readonly api = inject(CcwisApi);
  private readonly glance = inject(SubsidyPaymentsGlance);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();

  protected readonly view = signal<CaseSubsidyPayments | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly date = shortDate;
  protected readonly programLabel = (p: string) => PROGRAM_LABEL[p] ?? p;
  protected readonly statusOf = (p: CaseSubsidyPayment) => STATUS[p.status] ?? p.status;
  protected readonly agreementsOf = (personId: string) =>
    (this.view()?.agreements ?? []).filter((a) => a.childPersonId === personId);
  private readonly childName = computed(
    () => new Map((this.view()?.children ?? []).map((c) => [c.personId, c.name])),
  );

  protected readonly columns: GridColumn<CaseSubsidyPayment>[] = [
    { key: 'number', label: 'Payment ID', value: (p) => p.paymentNumber ?? '—' },
    { key: 'detail', label: 'Payment detail ID', value: (p) => p.detailNumber ?? '—' },
    {
      key: 'date',
      label: 'Payment date',
      value: (p) => (p.paymentDate ? shortDate(p.paymentDate) : 'Not paid yet'),
      sortValue: (p) => p.paymentDate ?? '',
    },
    { key: 'type', label: 'Payment type', value: (p) => this.programLabel(p.program) },
    { key: 'status', label: 'Payment status', value: (p) => this.statusOf(p) },
    {
      key: 'from',
      label: 'Service start date',
      value: (p) => shortDate(p.serviceFrom),
      sortValue: (p) => p.serviceFrom,
    },
    {
      key: 'to',
      label: 'Service end date',
      value: (p) => shortDate(p.serviceTo),
      sortValue: (p) => p.serviceTo,
    },
    {
      key: 'amount',
      label: 'Payment amount',
      align: 'end',
      value: (p) => dollars(p.amountCents),
      sortValue: (p) => p.amountCents,
    },
    { key: 'payee', label: 'Payee', value: (p) => p.payeeName ?? '—' },
    {
      key: 'month',
      label: 'Month',
      value: (p) => monthName(p.periodMonth),
      sortValue: (p) => p.periodMonth,
    },
    { key: 'child', label: 'Child', value: (p) => this.childName().get(p.childPersonId) ?? '' },
    {
      key: 'funding',
      label: 'Funding',
      value: (p) => this.codes.label('funding-source', p.fundingSource),
    },
  ];

  async ngOnInit(): Promise<void> {
    try {
      void this.codes.load('sex', 'funding-source').catch(() => undefined);
      const v = await this.api.caseSubsidyPayments(this.case().id);
      this.view.set(v);
      this.glance.view.set(v);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  ngOnDestroy(): void {
    this.glance.view.set(null);
  }
}
