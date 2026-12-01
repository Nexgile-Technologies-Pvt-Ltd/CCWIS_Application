import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent, shortDate } from '@ccwis/design/angular';
import { CodeLabels } from '../../shared/labels';
import { money } from './finance-page.component';
import { type PayeeVendor, TaxIdComponent } from './payables-parts';

/** What the Payment Information window shows (from the purchase payments list). */
export interface PurchasePaymentInfo {
  caseId: string;
  authorizationNumber: string | null;
  vendor: string;
  payee: PayeeVendor | null;
  mailCode: string | null;
  service: string;
  startOn: string | null;
  endOn: string | null;
  payment: {
    paymentNumber: string | null;
    invoiceNumber: string;
    paidOn: string | null;
    paymentType: string;
    costNotToExceedCents: number;
    actualCostCents: number;
    paymentMethod: string | null;
    status: string;
    checkStatus: string | null;
  };
}

/**
 * Increment 186 (S1 Fin013 r100: Payment Information window): the vendor payment information and
 * the Purchase Authorization View (the case's finance records). "Payment & Interface Status" waits
 * for the accounting interface (FIN-PAY-11) and is not shown.
 */
@Component({
  selector: 'ccwis-purchase-payment-dialog',
  imports: [IconComponent, RouterLink, TaxIdComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog aria-labelledby="ppi-h">
      @if (info(); as i) {
        <h2 id="ppi-h">Payment information {{ i.payment.paymentNumber }}</h2>
        <div class="ds-detail-groups">
          <section class="ds-detail-group">
            <h3><ds-icon name="store" [size]="20" />Payee</h3>
            <dl class="ds-dl">
              <dt>Vendor ID</dt>
              <dd>{{ i.payee?.vendorNumber ?? 'Not recorded' }}</dd>
              <dt>Payee/Vendor name</dt>
              <dd>{{ i.vendor }}</dd>
              <dt>Tax ID</dt>
              <dd><ccwis-tax-id [payee]="i.payee" [name]="i.vendor" /></dd>
              <dt>Mail code</dt>
              <dd>{{ i.mailCode ?? 'Not recorded' }}</dd>
              <dt>Payment address</dt>
              <dd>{{ i.payee?.address ?? 'Not recorded' }}</dd>
            </dl>
          </section>
          <section class="ds-detail-group">
            <h3><ds-icon name="attach_money" [size]="20" />Payment</h3>
            <dl class="ds-dl">
              <dt>Payment ID</dt>
              <dd>{{ i.payment.paymentNumber }}</dd>
              <dt>Invoice</dt>
              <dd>{{ i.payment.invoiceNumber }}</dd>
              <dt>Payment type</dt>
              <dd>{{ codes.label('finance-payment-type', i.payment.paymentType) }}</dd>
              <dt>Payment method</dt>
              <dd>{{ codes.label('pa-payment-method', i.payment.paymentMethod) }}</dd>
              <dt>Payment date</dt>
              <dd>{{ i.payment.paidOn ? date(i.payment.paidOn) : 'Not paid yet' }}</dd>
              <dt>Check status</dt>
              <dd>
                {{ i.payment.checkStatus ? codes.label('check-status', i.payment.checkStatus) : 'None' }}
              </dd>
            </dl>
          </section>
          <section class="ds-detail-group">
            <h3><ds-icon name="shopping_basket" [size]="20" />Service and cost</h3>
            <dl class="ds-dl">
              <dt>Service</dt>
              <dd>{{ i.service }}</dd>
              <dt>Start and end dates</dt>
              <dd>{{ i.startOn ? date(i.startOn) : '' }} to {{ i.endOn ? date(i.endOn) : '' }}</dd>
              <dt>Cost not to exceed</dt>
              <dd>{{ money(i.payment.costNotToExceedCents) }}</dd>
              <dt>Actual cost</dt>
              <dd>{{ money(i.payment.actualCostCents) }}</dd>
            </dl>
          </section>
        </div>
        <div class="actions">
          <a class="ds-btn" [routerLink]="['/app/finance/cases', i.caseId]"
            >Purchase authorization view<span class="sr-only"> {{ i.authorizationNumber }}</span></a
          >
          <button type="button" class="ds-btn" (click)="close()">Close</button>
        </div>
      }
    </dialog>
  `,
  styles: `
    dialog {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg);
      color: var(--text);
      padding: 1.25rem;
      width: min(40rem, calc(100vw - 2rem));
    }
    dialog::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    h2 {
      margin-top: 0;
      font-size: 1.25rem;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-top: 1rem;
    }
  `,
})
export class PurchasePaymentDialogComponent {
  protected readonly codes = inject(CodeLabels);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly info = signal<PurchasePaymentInfo | null>(null);
  protected readonly date = shortDate;
  protected readonly money = money;

  open(info: PurchasePaymentInfo): void {
    this.info.set(info);
    this.dialog().nativeElement.showModal();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }
}
