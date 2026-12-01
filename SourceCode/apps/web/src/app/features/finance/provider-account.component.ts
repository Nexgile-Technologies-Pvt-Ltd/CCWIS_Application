import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AlertComponent,
  BadgeComponent,
  BreadcrumbComponent,
  IconComponent,
  RecordHeaderComponent,
  RecordLayoutComponent,
  SectionMenuComponent,
  shortDate,
  ungrouped,
} from '@ccwis/design/angular';
import { PROVIDER_ACCOUNT_TABS } from '../../shared/page-menus';
import { UiSettings } from '../../core/ui-settings.service';
import { GlanceRailComponent } from '../../shared/glance-rail.component';
import { accountGlance } from './account-glance';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday, SessionService } from '../../core/session/session.service';
import { CodeLabels } from '../../shared/labels';
import { money } from './finance-page.component';
import { type DetailsOutcome, OverpaymentDetailsComponent } from './overpayment-details.component';
import type { AccountView, Overpayment } from './provider-account.types';
import { ProviderInfoComponent } from './provider-info.component';
import { DocumentsPanelComponent } from '../../shared/documents-panel.component';

const TABS = PROVIDER_ACCOUNT_TABS;
type Tab = (typeof TABS)[number]['key'];
const KIND: Record<string, string> = {
  receipt: 'Receipt',
  offset: 'Offset',
  'write-off': 'Write-off',
  reversal: 'Reversal',
};
const ENTRY_STATUS: Record<string, string> = {
  posted: 'Approved',
  requested: 'Pending',
  returned: 'Denied',
  pending: 'Pending',
  voided: 'Voided',
  reversed: 'Reversed',
};
const EMPTY_PLAN = {
  receivableId: '',
  option: 'monthly-amount',
  value: null as number | null,
  startOn: '',
  reasons: '',
};

/**
 * A provider's accounts receivable (increment 169; S1 Fin016–Fin022, FD 14 images 2, 5, 9, 14, 16):
 * the summary with balances by receivable type, the provider's overpayments (client, date
 * identified, aging, A/R, collection and write-off status), each overpayment's details (write-off
 * history, collection status, notices, fiscal audit trail), the collection history and the payment
 * plans. Receipts, write-offs, reversals and new receivables stay on the receivables page.
 */
@Component({
  selector: 'ccwis-provider-account',
  imports: [
    FormsModule,
    AlertComponent,
    RecordHeaderComponent,
    BadgeComponent,
    BreadcrumbComponent,
    IconComponent,
    OverpaymentDetailsComponent,
    ProviderInfoComponent,
    DocumentsPanelComponent,
    ...[RecordLayoutComponent, SectionMenuComponent, GlanceRailComponent],
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './provider-account.component.html',
  styleUrl: './finance.css',
})
export class ProviderAccountComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  readonly providerRefId = input.required<string>();

  protected readonly tabs = TABS;
  /** Increment 196: the tabs in the left menu and the right rail. */
  /** Increment 200: the shared section menu, with an icon per section. */
  protected readonly menu = ungrouped(TABS.map((t) => ({ id: t.key, label: t.label, icon: t.icon })));
  protected readonly ui = inject(UiSettings);
  protected readonly glance = accountGlance;
  protected readonly tab = signal<Tab>('summary');
  /** Increment 259 (look kit): the band's heading is the section chosen; Print prints the account. */
  protected readonly tabLabel = computed(() => TABS.find((t) => t.key === this.tab())?.label ?? '');
  protected print(): void {
    window.print();
  }
  protected readonly view = signal<AccountView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly selected = signal<string | null>(null);
  protected readonly date = shortDate;
  protected readonly money = money;
  protected readonly today = agencyToday();
  protected readonly canEnter = computed(() => this.session.can('finance.payment.use', 'use'));
  protected readonly current = computed(
    () => this.view()?.overpayments.find((o) => o.id === this.selected()) ?? null,
  );
  protected readonly open = computed(() =>
    (this.view()?.overpayments ?? []).filter((o) => o.status === 'open'),
  );
  protected plan = { ...EMPTY_PLAN };

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load('receivable-payment-type', 'ar-status', 'collection-status', 'receipt-method');
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      this.view.set(await this.api.financeGet<AccountView>(`receivables/providers/${this.providerRefId()}`));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected kind = (k: string) => KIND[k] ?? k;
  protected entryStatus = (s: string) => ENTRY_STATUS[s] ?? s;
  protected typeLabel = (t: string) =>
    t === 'run-shortfall'
      ? 'Raised by a payment run'
      : t === 'not-linked'
        ? 'Not linked to a payment'
        : this.codes.label('receivable-payment-type', t);
  protected numberOf = (id: string) =>
    this.view()?.overpayments.find((o) => o.id === id)?.receivableNumber ?? '';
  /** FIN-AR-15 (S1 r177 View Receipt): the overpayment whose receipts and offsets are shown. */
  protected readonly receiptsFor = signal<string | null>(null);
  protected collectionsOf = (id: string) =>
    (this.view()?.collections ?? []).filter((c) => c.receivableId === id);
  protected writeOffsOf = (id: string) => (this.view()?.writeOffs ?? []).filter((w) => w.receivableId === id);

  /** WAI-ARIA tabs: arrow keys move between the tabs. */
  protected onKey(event: KeyboardEvent): void {
    const i = TABS.findIndex((t) => t.key === this.tab());
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = TABS[(i + step + TABS.length) % TABS.length]!;
    this.tab.set(next.key);
    document.getElementById('patab-' + next.key)?.focus();
  }

  protected details(o: Overpayment): void {
    this.selected.set(o.id);
  }

  protected async changed(outcome: DetailsOutcome): Promise<void> {
    if ('problem' in outcome) {
      this.problem.set(outcome.problem);
      return;
    }
    this.problem.set(null);
    this.notice.set(outcome.message);
    await this.load();
  }

  protected savePlan = async () => {
    this.problem.set(null);
    this.notice.set('');
    this.busy.set(true);
    try {
      const p = this.plan;
      const value = p.option === 'monthly-amount' ? Math.round((p.value ?? 0) * 100) : (p.value ?? 0);
      await this.api.financePost(`receivables/${p.receivableId}/payment-plan`, {
        option: p.option,
        value,
        startOn: p.startOn,
        ...(p.reasons.trim() ? { reasons: p.reasons } : {}),
      });
      this.plan = { ...EMPTY_PLAN };
      this.notice.set('Payment plan saved.');
      await this.load();
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  };
}
