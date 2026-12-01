import { ChangeDetectionStrategy, Component, inject, input, type OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CodeLabels } from '../../shared/labels';
import { type PayeeVendor, TaxIdComponent } from './payables-parts';
import { IconComponent } from '@ccwis/design/angular';

/** Increment 187 (FD 14 image 2 Provider Information): what the provider account shows. */
export interface ProviderInformation {
  payee: (PayeeVendor & { categories: string[] }) | null;
  mailCode: string | null;
  currentPlacements: number;
  paymentAddress: string | null;
  categories: string[];
  homePhone: string | null;
  workPhone: string | null;
  extension: string | null;
  fax: string | null;
}

const NOT_RECORDED = 'Not recorded';

/**
 * Increment 187 (FD 14 image 2; FIN-AR-4, FIN-VEN-7, FIN-PAY-21): the provider information on the
 * accounts receivable summary (tax id masked with the audited reveal, tax id type, mail code,
 * current placements, payment address, provider category, phones and fax) and the Provider Payment
 * History button.
 */
@Component({
  selector: 'ccwis-provider-info',
  imports: [IconComponent, RouterLink, TaxIdComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let i = info();
    <h2 class="h3">Provider information</h2>
    <div class="ds-detail-groups">
      <section class="ds-detail-group">
        <h3><ds-icon name="attach_money" [size]="20" />Tax and payment</h3>
        <dl class="ds-dl">
          <dt>Tax ID</dt>
          <dd><ccwis-tax-id [payee]="i.payee" [name]="name()" /></dd>
          <dt>Tax ID type</dt>
          <dd>{{ i.payee ? codes.label('vendor-tin-type', i.payee.tinType) : notRecorded }}</dd>
          <dt>Mail code</dt>
          <dd>{{ i.mailCode ?? notRecorded }}</dd>
          <dt>Payment address</dt>
          <dd>{{ i.paymentAddress ?? notRecorded }}</dd>
        </dl>
      </section>
      <section class="ds-detail-group">
        <h3><ds-icon name="store" [size]="20" />Provider</h3>
        <dl class="ds-dl">
          <dt>Current placements</dt>
          <dd>{{ i.currentPlacements }}</dd>
          <dt>Provider category</dt>
          <dd>{{ categories() }}</dd>
        </dl>
      </section>
      <section class="ds-detail-group">
        <h3><ds-icon name="phone" [size]="20" />Phones</h3>
        <dl class="ds-dl">
          <dt>Home phone</dt>
          <dd>{{ i.homePhone ?? notRecorded }}</dd>
          <dt>Work phone</dt>
          <dd>{{ i.workPhone ?? notRecorded }}{{ i.extension ? ' ext. ' + i.extension : '' }}</dd>
          <dt>Fax</dt>
          <dd>{{ i.fax ?? notRecorded }}</dd>
        </dl>
      </section>
    </div>
    <a class="ds-btn" [routerLink]="['/app/finance/providers', providerRefId(), 'payments']"
      >Provider payment history</a
    >
  `,
})
export class ProviderInfoComponent implements OnInit {
  protected readonly codes = inject(CodeLabels);
  readonly info = input.required<ProviderInformation>();
  readonly name = input.required<string>();
  readonly providerRefId = input.required<string>();
  protected readonly notRecorded = NOT_RECORDED;

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load('vendor-tin-type', 'provider-category');
    } catch {
      // The labels fall back to the keys; the page's own error banner reports API problems.
    }
  }

  protected categories(): string {
    const list = this.info().categories.map((c) => this.codes.label('provider-category', c));
    return list.length ? list.join(', ') : NOT_RECORDED;
  }
}
