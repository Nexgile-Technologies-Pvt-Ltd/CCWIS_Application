import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { IconComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import { money } from './finance-page.component';
import { type PayeeVendor, TaxIdComponent } from './payables-parts';

interface StatementLine {
  id: string;
  detailNumber: string | null;
  childName: string;
  clientId: string;
  caseNumber: string;
  serviceFrom: string;
  serviceTo: string;
  days: number;
  dailyRateCents: number;
  fundingSource: string;
  amountCents: number;
  offsetCents: number;
  netPaidCents: number;
}
export interface PaymentStatement {
  paymentNumber: string;
  periodMonth: string;
  providerId: string;
  providerName: string;
  payee: PayeeVendor | null;
  paymentType: string;
  status: string;
  checkStatus: string | null;
  paidOn: string | null;
  serviceFrom: string;
  serviceTo: string;
  grossCents: number;
  offsetCents: number;
  netPaidCents: number;
  hiddenLines: number;
  lines: StatementLine[];
}

/**
 * Increment 186 (S1 Fin012 r91: View Payment): the Maintenance/Subsidy Payment tab (provider and
 * payment information) and the Payment Statement tab (every child paid under the Payment ID).
 * "Payment & Interface Status" waits for the accounting interface (FIN-PAY-11) and is not shown.
 */
@Component({
  selector: 'ccwis-payment-statement-dialog',
  imports: [IconComponent, TaxIdComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog aria-labelledby="ps-h">
      <h2 id="ps-h">View payment {{ statement()?.paymentNumber }}</h2>
      @if (problem()) {
        <p class="ds-error" role="alert">{{ problem() }}</p>
      }
      @if (statement(); as s) {
        <div class="tabs" role="tablist" aria-label="Payment">
          <button
            type="button"
            role="tab"
            id="ps-t1"
            aria-controls="ps-p1"
            [attr.aria-selected]="tab() === 'payment'"
            (click)="tab.set('payment')"
          >
            Maintenance/Subsidy Payment
          </button>
          <button
            type="button"
            role="tab"
            id="ps-t2"
            aria-controls="ps-p2"
            [attr.aria-selected]="tab() === 'statement'"
            (click)="tab.set('statement')"
          >
            Payment Statement
          </button>
        </div>
        @if (tab() === 'payment') {
          <div role="tabpanel" id="ps-p1" aria-labelledby="ps-t1">
            <div class="ds-detail-groups">
              <section class="ds-detail-group">
                <h3><ds-icon name="store" [size]="20" />Payee</h3>
                <dl class="ds-dl">
                  <dt>Provider ID</dt>
                  <dd>{{ s.providerId }}</dd>
                  <dt>Payee/Provider name</dt>
                  <dd>{{ s.providerName }}</dd>
                  <dt>Tax ID</dt>
                  <dd><ccwis-tax-id [payee]="s.payee" [name]="s.providerName" /></dd>
                  <dt>Payment address</dt>
                  <dd>{{ s.payee?.address ?? 'Not recorded' }}</dd>
                </dl>
              </section>
              <section class="ds-detail-group">
                <h3><ds-icon name="attach_money" [size]="20" />Payment</h3>
                <dl class="ds-dl">
                  <dt>Payment ID</dt>
                  <dd>{{ s.paymentNumber }}</dd>
                  <dt>Payment type</dt>
                  <dd>{{ codes.label('finance-payment-type', s.paymentType) }}</dd>
                  <dt>Service period</dt>
                  <dd>{{ date(s.serviceFrom) }} to {{ date(s.serviceTo) }}</dd>
                  <dt>Payment status</dt>
                  <dd>{{ s.status === 'approved' ? 'Paid' : s.status }}</dd>
                  <dt>Payment date</dt>
                  <dd>{{ s.paidOn ? date(s.paidOn) : '' }}</dd>
                  <dt>Check status</dt>
                  <dd>{{ s.checkStatus ? codes.label('check-status', s.checkStatus) : 'None' }}</dd>
                </dl>
              </section>
              <section class="ds-detail-group">
                <h3><ds-icon name="account_balance" [size]="20" />Amounts</h3>
                <dl class="ds-dl">
                  <dt>Gross amount</dt>
                  <dd>{{ money(s.grossCents) }}</dd>
                  <dt>Offset amount</dt>
                  <dd>{{ money(s.offsetCents) }}</dd>
                  <dt>Net amount</dt>
                  <dd>{{ money(s.netPaidCents) }}</dd>
                </dl>
              </section>
            </div>
          </div>
        } @else {
          <div role="tabpanel" id="ps-p2" aria-labelledby="ps-t2" class="table-wrap" tabindex="0">
            <table class="grid">
              <caption>
                Children paid under payment
                {{
                  s.paymentNumber
                }}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Payment detail ID</th>
                  <th scope="col">Client ID</th>
                  <th scope="col">Child</th>
                  <th scope="col">Case</th>
                  <th scope="col">Service period</th>
                  <th scope="col">Days</th>
                  <th scope="col">Funding</th>
                  <th scope="col">Gross</th>
                  <th scope="col">Offset</th>
                  <th scope="col">Net</th>
                </tr>
              </thead>
              <tbody>
                @for (l of s.lines; track l.id) {
                  <tr>
                    <td>{{ l.detailNumber }}</td>
                    <td>{{ l.clientId }}</td>
                    <td>{{ l.childName }}</td>
                    <td>{{ l.caseNumber }}</td>
                    <td>{{ date(l.serviceFrom) }} to {{ date(l.serviceTo) }}</td>
                    <td>{{ l.days }}</td>
                    <td>{{ codes.label('funding-source', l.fundingSource) }}</td>
                    <td>{{ money(l.amountCents) }}</td>
                    <td>{{ money(l.offsetCents) }}</td>
                    <td>{{ money(l.netPaidCents) }}</td>
                  </tr>
                }
              </tbody>
            </table>
            @if (s.hiddenLines) {
              <p class="hidden-note">{{ s.hiddenLines }} child not shown (restricted or sealed case).</p>
            }
          </div>
        }
      }
      <div class="actions">
        <button type="button" class="ds-btn" (click)="close()">Close</button>
      </div>
    </dialog>
  `,
  styleUrl: './finance.css',
  styles: `
    dialog {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg);
      color: var(--text);
      padding: 1.25rem;
      width: min(60rem, calc(100vw - 2rem));
    }
    dialog::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    h2 {
      margin-top: 0;
      font-size: 1.25rem;
    }
    .actions {
      margin-top: 1rem;
    }
  `,
})
export class PaymentStatementDialogComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly statement = signal<PaymentStatement | null>(null);
  protected readonly problem = signal('');
  protected readonly tab = signal<'payment' | 'statement'>('payment');
  protected readonly date = shortDate;
  protected readonly money = money;

  async open(paymentNumber: string): Promise<void> {
    this.statement.set(null);
    this.problem.set('');
    this.tab.set('payment');
    this.dialog().nativeElement.showModal();
    try {
      await this.codes.load('check-status', 'finance-payment-type', 'funding-source');
      this.statement.set(
        await this.api.financeGet<PaymentStatement>(`maintenance-payments/statements/${paymentNumber}`),
      );
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }
}
