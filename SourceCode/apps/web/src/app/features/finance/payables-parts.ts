import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CcwisApi } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { CodeLabels } from '../../shared/labels';

/** A payee's vendor record as the payable lists show it (never the full tax id). */
export interface PayeeVendor {
  vendorId: string;
  vendorNumber: string | null;
  tinMasked: string;
  tinType: string;
  address: string;
}

/** Statuses the accounting interface sets (finance.payables-settings `check-status-reserved`). */
const RESERVED = ['interfaced'];

/**
 * Increment 186 (S1 r89, r98; FD 14 images 2, 6, 15: Tax ID with the eye): the masked tax id and, for
 * staff allowed to, the audited reveal of the full one (D-6, the vendor reveal).
 */
@Component({
  selector: 'ccwis-tax-id',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (payee(); as v) {
      <span>{{ shown() ?? v.tinMasked }}</span>
      @if (canReveal()) {
        <button type="button" class="ds-btn small link" (click)="toggle(v)" [attr.aria-pressed]="!!shown()">
          {{ shown() ? 'Hide' : 'Show' }}<span class="sr-only"> the tax ID of {{ name() }}</span>
        </button>
      }
      @if (problem()) {
        <span class="ds-error" role="alert"> {{ problem() }}</span>
      }
    } @else {
      <span class="ds-muted">No vendor record</span>
    }
  `,
})
export class TaxIdComponent {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  readonly payee = input<PayeeVendor | null>(null);
  readonly name = input('the payee');
  protected readonly shown = signal<string | null>(null);
  protected readonly problem = signal('');
  protected readonly canReveal = computed(() => this.session.can('finance.vendor.tin-reveal', 'use'));

  protected async toggle(v: PayeeVendor): Promise<void> {
    if (this.shown()) return this.shown.set(null);
    try {
      const r = (await this.api.financePost(`vendors/${v.vendorId}/tin/reveal`)) as { tin: string };
      this.shown.set(r.tin);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }
}

/**
 * Increment 186 (S1 r93-94 and r102-103: Update Check Status): Cancelled, Remailed or Returned on a
 * paid payment. "Interfaced" is not offered; the accounting interface sets it.
 */
@Component({
  selector: 'ccwis-check-status-form',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="check" (ngSubmit)="save()">
      <label [for]="id()"
        >Check status<span class="sr-only"> of payment {{ paymentNumber() }}</span></label
      >
      <select [id]="id()" name="checkStatus" [(ngModel)]="value">
        <option value="">Select</option>
        @for (o of options(); track o.key) {
          <option [value]="o.key">{{ o.label }}</option>
        }
      </select>
      <button type="submit" class="ds-btn small" [disabled]="busy() || !value">
        Update<span class="sr-only"> the check status of payment {{ paymentNumber() }}</span>
      </button>
      @if (problem()) {
        <span class="ds-error" role="alert">{{ problem() }}</span>
      }
    </form>
  `,
  styles: `
    .check {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
      align-items: center;
    }
  `,
})
export class CheckStatusFormComponent {
  private readonly api = inject(CcwisApi);
  private readonly codes = inject(CodeLabels);
  readonly paymentNumber = input.required<string>();
  readonly changed = output<string>();
  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected value = '';
  protected readonly id = computed(() => `cs-${this.paymentNumber()}`);
  protected readonly options = computed(() =>
    this.codes.options('check-status').filter((o) => !RESERVED.includes(o.key)),
  );

  protected async save(): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      await this.api.financePost(`payments/${this.paymentNumber()}/check-status`, {
        checkStatus: this.value,
      });
      this.changed.emit(this.value);
      this.value = '';
    } catch (err) {
      this.problem.set(toProblem(err).message);
    } finally {
      this.busy.set(false);
    }
  }
}
