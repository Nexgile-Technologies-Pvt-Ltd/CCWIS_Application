import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DataGridComponent, type GridColumn } from '@ccwis/design/angular';
import type { RunReceivables } from '../../core/api/finance-types';
import { money } from './finance-page.component';

/**
 * Receivables on a payment run (increment 60, Q48-1): the open receivables the run offsets from what
 * it pays providers, and the recoveries it could not offset, raised as receivables.
 */
@Component({
  selector: 'ccwis-run-receivables',
  imports: [DataGridComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let r = receivables();
    @if (r.offsets.length || r.raised.length) {
      <section class="ds-card ds-banded block" aria-labelledby="rr-h">
        <header><h2 id="rr-h">Receivables</h2></header>
        <div class="ds-card-body">
          <ds-data-grid
            [caption]="'Receivables of this run'"
            [columns]="columns"
            [rows]="rows()"
            [searchable]="false"
            [filterable]="false"
          />
        </div>
      </section>
    }
  `,
  styleUrl: './finance.css',
})
export class RunReceivablesComponent {
  readonly receivables = input.required<RunReceivables>();
  protected readonly money = money;
  /** Increment 82: what the run offsets and raises, on the shared grid. */
  protected readonly rows = computed(() => {
    const r = this.receivables();
    return [
      ...r.offsets.map((o) => ({
        ...o,
        what: 'Offsets it from the payment',
        number: o.receivableNumber ?? '',
      })),
      ...r.raised.map((o) => ({
        ...o,
        what: 'Raises it: recoveries exceed the payment',
        number: o.receivableNumber ?? 'Raised when the run is approved',
      })),
    ];
  });
  protected readonly columns: GridColumn<{
    providerName: string;
    number: string;
    what: string;
    amountCents: number;
  }>[] = [
    { key: 'provider', label: 'Provider', value: (o) => o.providerName },
    { key: 'number', label: 'Receivable', value: (o) => o.number },
    { key: 'what', label: 'What the run does', value: (o) => o.what },
    {
      key: 'amount',
      label: 'Amount',
      align: 'end',
      value: (o) => money(o.amountCents),
      sortValue: (o) => o.amountCents,
    },
  ];
}
