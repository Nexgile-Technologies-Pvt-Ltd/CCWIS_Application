import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { shortDate } from '@ccwis/design/angular';
import { CodeLabels } from '../../shared/labels';
import { money } from './finance-page.component';

/** One row of a payment history (API `HistoryRow`). */
export interface HistoryPayment {
  key: string;
  paymentNumber: string | null;
  detailNumber: string | null;
  paymentType: string;
  categoryCode: string | null;
  paymentDate: string | null;
  status: string;
  checkStatus: string | null;
  payee: string;
  serviceFrom: string | null;
  serviceTo: string | null;
  totalCents: number;
}
export interface HistoryFilter {
  paymentType: string;
  from: string;
  to: string;
}

/** CSV of the rows shown (FD 14 image 12 DOWNLOAD); quotes every field. */
export function historyCsv(rows: readonly HistoryPayment[], label: (type: string) => string): string {
  const head = ['Payment ID', 'Payment detail ID', 'Payment type', 'Category code', 'Payment date'];
  const cells = (r: HistoryPayment) => [
    r.paymentNumber ?? '',
    r.detailNumber ?? '',
    label(r.paymentType),
    r.categoryCode ?? '',
    r.paymentDate ?? '',
    r.status,
    r.payee,
    (r.totalCents / 100).toFixed(2),
  ];
  const all = [[...head, 'Payment status', 'Payee', 'Total amount'], ...rows.map(cells)];
  return all.map((line) => line.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(',')).join('\r\n');
}

/**
 * Increment 187 (FD 14 image 12 Payment History): the filters by payment type and payment dates,
 * the grid (Payment ID, Payment Type, Category Code, Payment Date, Payment Status, Payee, Total
 * Amount) and DOWNLOAD (CSV, or the print window to save as PDF). Shared by the client and provider
 * payment histories.
 */
@Component({
  selector: 'ccwis-payment-history-table',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form
      class="month block"
      role="search"
      [attr.aria-label]="'Filter ' + caption()"
      (ngSubmit)="search.emit(filter)"
    >
      <div class="ds-field">
        <label [for]="id() + '-type'">Payment type</label>
        <select [id]="id() + '-type'" name="paymentType" [(ngModel)]="filter.paymentType">
          <option value="">All</option>
          @for (o of codes.options('finance-payment-type'); track o.key) {
            <option [value]="o.key">{{ o.label }}</option>
          }
        </select>
      </div>
      <div class="ds-field">
        <label [for]="id() + '-from'">Payment dates from</label>
        <input [id]="id() + '-from'" name="from" type="date" [(ngModel)]="filter.from" />
      </div>
      <div class="ds-field">
        <label [for]="id() + '-to'">To</label>
        <input [id]="id() + '-to'" name="to" type="date" [(ngModel)]="filter.to" />
      </div>
      <button type="submit" class="ds-btn">Show</button>
      <button type="button" class="ds-btn" [disabled]="!rows().length" (click)="download()">
        Download<span class="sr-only"> {{ caption() }} as a spreadsheet (CSV)</span>
      </button>
      <button type="button" class="ds-btn" [disabled]="!rows().length" (click)="print()">
        Print or save as PDF
      </button>
    </form>
    <div class="table-wrap block" tabindex="0" role="region" [attr.aria-label]="caption()">
      <table class="grid">
        <caption>
          {{
            caption()
          }}
        </caption>
        <thead>
          <tr>
            <th scope="col">Payment ID</th>
            <th scope="col">Payment type</th>
            <th scope="col">Category code</th>
            <th scope="col">Payment date</th>
            <th scope="col">Payment status</th>
            <th scope="col">Payee</th>
            <th scope="col">Service period</th>
            <th scope="col">Total amount</th>
          </tr>
        </thead>
        <tbody>
          @for (r of rows(); track r.key) {
            <tr>
              <td>
                {{ r.paymentNumber ?? 'Not numbered' }}{{ r.detailNumber ? ' · ' + r.detailNumber : '' }}
              </td>
              <td>{{ codes.label('finance-payment-type', r.paymentType) }}</td>
              <td>{{ r.categoryCode ? codes.label('fiscal-category', r.categoryCode) : '' }}</td>
              <td>{{ r.paymentDate ? date(r.paymentDate) : '' }}</td>
              <td>
                {{ r.status === 'paid' ? 'Paid' : r.status
                }}{{ r.checkStatus ? ' · ' + codes.label('check-status', r.checkStatus) : '' }}
              </td>
              <td>{{ r.payee }}</td>
              <td>
                {{ r.serviceFrom ? date(r.serviceFrom) : ''
                }}{{ r.serviceTo ? ' to ' + date(r.serviceTo) : '' }}
              </td>
              <td>{{ money(r.totalCents) }}</td>
            </tr>
          } @empty {
            <tr>
              <td colspan="8">No payment found.</td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
  styleUrl: './finance.css',
})
export class PaymentHistoryTableComponent {
  protected readonly codes = inject(CodeLabels);
  readonly rows = input.required<readonly HistoryPayment[]>();
  readonly caption = input.required<string>();
  readonly id = input('ph');
  readonly fileName = input('payment-history');
  readonly search = output<HistoryFilter>();
  protected filter: HistoryFilter = { paymentType: '', from: '', to: '' };
  protected readonly date = shortDate;
  protected readonly money = money;

  protected download(): void {
    const csv = historyCsv(this.rows(), (t) => this.codes.label('finance-payment-type', t));
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${this.fileName()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  protected print(): void {
    window.print();
  }
}

/** The query string of a history filter. */
export function historyQuery(f: HistoryFilter): string {
  const q = new URLSearchParams();
  if (f.paymentType) q.set('paymentType', f.paymentType);
  if (f.from) q.set('from', f.from);
  if (f.to) q.set('to', f.to);
  return q.toString();
}
