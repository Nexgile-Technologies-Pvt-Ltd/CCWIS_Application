import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import { printAssessment } from '../../shared/assessment-print';
import { money } from './finance-page.component';
import type { AccountView, Notice, Overpayment, TrailEntry } from './provider-account.types';

/** What the details tell the provider account: a message, or a problem to show. */
export type DetailsOutcome = { message: string } | { problem: ApiProblem };

/**
 * Increment 169 (FD 14 image 16 "Overpayment Details"): one overpayment's write-off history, its
 * collection status (UPDATE OVERPAYMENTS), the collection notices (FD 14 image 5; printed, and the
 * generation recorded) and the FISCAL AUDIT TRAIL.
 */
@Component({
  selector: 'ccwis-overpayment-details',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './overpayment-details.component.html',
  styleUrl: './finance.css',
})
export class OverpaymentDetailsComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly overpayment = input.required<Overpayment>();
  readonly writeOffs = input.required<AccountView['writeOffs']>();
  readonly canEnter = input(false);
  readonly changed = output<DetailsOutcome>();

  protected readonly notices = signal<Notice[]>([]);
  protected readonly trail = signal<TrailEntry[] | null>(null);
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly money = money;
  protected collection = '';

  constructor() {
    effect(() => {
      const o = this.overpayment();
      this.collection = o.collectionStatus ?? '';
      this.trail.set(null);
      void this.loadNotices(o.id);
    });
  }

  protected typeLabel = (t: string) =>
    t === 'run-shortfall'
      ? 'Raised by a payment run'
      : t === 'not-linked'
        ? 'Not linked to a payment'
        : this.codes.label('receivable-payment-type', t);

  private async loadNotices(id: string): Promise<void> {
    try {
      this.notices.set(await this.api.financeGet<Notice[]>(`receivables/${id}/notices`));
    } catch (err) {
      this.changed.emit({ problem: toProblem(err) });
    }
  }

  protected async loadTrail(o: Overpayment): Promise<void> {
    try {
      this.trail.set(await this.api.financeGet<TrailEntry[]>(`receivables/${o.id}/audit-trail`));
    } catch (err) {
      this.changed.emit({ problem: toProblem(err) });
    }
  }

  protected printNotice = (o: Overpayment, n: Notice) =>
    this.run(async () => {
      await this.api.financePost(`receivables/${o.id}/notices`, { template: n.template });
      const el = document.getElementById('notice-' + n.template);
      if (el) printAssessment(el, `${n.title} · ${o.receivableNumber ?? ''}`);
      return `${n.title} generated.`;
    });

  protected updateCollection = (o: Overpayment) =>
    this.run(async () => {
      await this.api.financePost(`receivables/${o.id}/collection-status`, {
        collectionStatus: this.collection,
      });
      return 'Collection status updated.';
    });

  private async run(work: () => Promise<string>): Promise<void> {
    this.busy.set(true);
    try {
      this.changed.emit({ message: await work() });
    } catch (err) {
      this.changed.emit({ problem: toProblem(err) });
    } finally {
      this.busy.set(false);
    }
  }
}
