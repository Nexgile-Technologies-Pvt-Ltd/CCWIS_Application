import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import {
  AlertComponent,
  DataGridComponent,
  IconComponent,
  shortDate,
  StatusChipComponent,
  type GridColumn,
} from '@ccwis/design/angular';
import type { FinanceCaseRef } from '../../core/api/casework-types';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels, personName, statusOf } from '../../shared/labels';
import { printAssessment } from '../../shared/assessment-print';
import { DocumentsPanelComponent } from '../../shared/documents-panel.component';
import { money } from './finance-page.component';
import { PA_LEVEL, PurchaseDecisionComponent } from './purchase-decision.component';
import { type PurchaseFormChoices, PurchaseRequestFormComponent } from './purchase-request-form.component';

interface HistoryRow {
  at: string | null;
  forwardedFrom: string | null;
  level: string;
  decidedBy: string | null;
  decidedAt: string | null;
  status: string;
}
interface Purchase {
  id: string;
  childPersonId: string | null;
  planItemId: string | null;
  serviceLogId: string | null;
  vendor: string;
  service: string;
  amountCents: number;
  neededOn: string | null;
  startOn: string | null;
  endOn: string | null;
  justification: string | null;
  fiscalCategory: string | null;
  status: string;
  levels: string[];
  approvedLevels: number;
  nextLevel: string | null;
  authorizationNumber: string | null;
  decisionNote: string | null;
  history: HistoryRow[];
  // Increment 238 (OOH-42..44, part B13).
  statusLabel?: string;
  vendorNumber?: string | null;
  actualCents?: number;
  fundingStatus?: string;
  paymentStatus?: string;
  supervisorNote?: string | null;
  paymentMethod?: string | null;
  assignedToName?: string | null;
  canDecide?: boolean;
}
interface PurchasesView extends PurchaseFormChoices {
  canRequest: boolean;
  canFund: boolean;
  authorizations: Purchase[];
}

const LEVEL: Record<string, string> = PA_LEVEL;

/**
 * Purchase authorizations (flex funds) for services in the case plan (reference FD 03 and FD 14;
 * increment 45): the family worker's request, the approval chain the amount sets, and the
 * authorization number (from creation since increment 186, FIN-PA-7). Increment 168: the vendor
 * register, service dates and justification, approval history and Print purchase authorization.
 * Increment 238 (OOH-42..44, part B13): the grid AUTHORIZATION ID / FISCAL CATEGORY CODE / SERVICE
 * TYPE / START DATE / END DATE / COST NOT TO EXCEED / ACTUAL AMOUNT / STATUS / REPORT, the request
 * form with SAVE, the invoices of a saved request, Send for approval, and each level's decision.
 */
@Component({
  selector: 'ccwis-purchases-section',
  imports: [
    IconComponent,
    AlertComponent,
    StatusChipComponent,
    DataGridComponent,
    DocumentsPanelComponent,
    PurchaseDecisionComponent,
    PurchaseRequestFormComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './purchases-section.component.html',
  styleUrl: '../casework/removals-section.component.css',
})
export class PurchasesSectionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<FinanceCaseRef>();
  /** Increment 186 (FIN-PA-1): the service log entry the worker asked a purchase for. */
  readonly serviceLogId = input<string | null>(null);
  readonly changed = output<string>();

  protected readonly view = signal<PurchasesView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly money = money;
  protected readonly statusOf = statusOf;
  protected readonly level = (l: string) => LEVEL[l] ?? l;
  protected readonly canRequest = computed(
    () => Boolean(this.view()?.canRequest) && this.case().status === 'open',
  );
  protected readonly children = computed(() =>
    this.case()
      .members.filter((m) => m.roles.includes('child'))
      .map((m) => ({ personId: m.personId, name: personName(m.person) })),
  );
  /** Increment 238 (B13): the purchase authorization grid. */
  protected readonly columns: GridColumn<Purchase>[] = [
    { key: 'id', label: 'Authorization ID', value: (p) => p.authorizationNumber ?? '' },
    {
      key: 'fiscal',
      label: 'Fiscal category code',
      value: (p) => (p.fiscalCategory ? this.codes.label('fiscal-category', p.fiscalCategory) : ''),
    },
    { key: 'service', label: 'Service type', value: (p) => p.service },
    {
      key: 'start',
      label: 'Start date',
      value: (p) => shortDate(p.startOn ?? ''),
      sortValue: (p) => p.startOn ?? '',
    },
    {
      key: 'end',
      label: 'End date',
      value: (p) => shortDate(p.endOn ?? ''),
      sortValue: (p) => p.endOn ?? '',
    },
    {
      key: 'cost',
      label: 'Cost not to exceed',
      align: 'end',
      value: (p) => money(p.amountCents),
      sortValue: (p) => p.amountCents,
    },
    {
      key: 'actual',
      label: 'Actual amount',
      align: 'end',
      value: (p) => money(p.actualCents ?? 0),
      sortValue: (p) => p.actualCents ?? 0,
    },
    {
      key: 'status',
      label: 'Status',
      value: (p) => p.statusLabel ?? p.status,
      // Increment 259 (look kit): the status as a pill in its tone.
      pill: (p) => statusOf(p.status).tone,
    },
    {
      key: 'report',
      label: 'Report',
      value: () => '',
      action: {
        label: () => 'Print',
        ariaLabel: (p) => `Print purchase authorization ${p.authorizationNumber ?? p.service}`,
        run: (p) => this.print(p),
      },
    },
  ];

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  protected serviceLog(id: string | null): string {
    const l = this.view()?.serviceLogs.find((x) => x.id === id);
    return l ? `${l.service} (${shortDate(l.plannedStart)})` : 'Not linked to the service log';
  }

  private async load(): Promise<void> {
    try {
      const view = await this.api.financeGet<PurchasesView>(
        `cases/${this.case().id}/purchase-authorizations`,
      );
      await this.codes.load('fiscal-category', 'pa-payment-method');
      this.view.set(view);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected name(personId: string | null): string {
    if (!personId) return 'The family';
    return personName(this.case().members.find((m) => m.personId === personId)?.person);
  }

  protected action(id: string | null): string {
    return this.view()?.planActions.find((a) => a.id === id)?.text ?? 'Not linked to a plan action';
  }

  /** FD 14 image 1, PRINT PURCHASE AUTHORIZATION: the authorization as shown, in a print window. */
  protected print(p: Purchase): void {
    const el = document.getElementById('pa-card-' + p.id);
    if (el) printAssessment(el, `Purchase authorization ${p.authorizationNumber ?? ''} · ${p.service}`);
  }

  /** The request form saved or sent it, or a level decided it: show the words and reload. */
  protected async refreshed(message: string): Promise<void> {
    this.notice.set(message);
    await this.load();
    this.changed.emit(message);
  }

  protected decided = (status: string) => this.refreshed(`Decision recorded: ${status}.`);

  protected submit = (p: Purchase) =>
    this.run(async () => {
      const r = (await this.api.financePost(`purchase-authorizations/${p.id}/transitions/submit`)) as {
        statusLabel: string;
      };
      return `Purchase authorization ${p.authorizationNumber ?? ''}: ${r.statusLabel}.`;
    });

  protected withdraw = (p: Purchase) =>
    this.run(async () => {
      await this.api.financePost(`purchase-authorizations/${p.id}/transitions/cancel`);
      return 'Purchase request withdrawn.';
    });

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      await this.refreshed(await work());
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
