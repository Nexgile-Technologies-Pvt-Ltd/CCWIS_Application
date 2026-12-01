import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  type OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  AlertComponent,
  DashboardGridComponent,
  DataGridComponent,
  IconComponent,
  KpiRowComponent,
  KpiTilesComponent,
  PageHeaderComponent,
  shortDate,
  StatusChipComponent,
  tileRows,
  type GridColumn,
  type PriorityAlert,
} from '@ccwis/design/angular';
import { purchaseFigures } from './finance-list-glance';
import { alertWhen, count, jumpTo, recentOf, tileSlices } from './finance-look';
import { purchaseTiles } from './finance-list-tiles';
import { ListRailComponent } from './list-rail.component';

import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { CodeLabels, statusOf } from '../../shared/labels';
import { DocumentsPanelComponent } from '../../shared/documents-panel.component';
import { money } from './finance-page.component';
import { CheckStatusFormComponent, type PayeeVendor, TaxIdComponent } from './payables-parts';
import { PurchasePaymentDialogComponent } from './purchase-payment-dialog.component';
import { PurchaseApprovalsComponent } from './purchase-approvals.component';

interface Authorized {
  id: string;
  caseId: string;
  authorizationNumber: string | null;
  caseNumber: string;
  clientId: string | null;
  clientName: string | null;
  vendor: string;
  payee: PayeeVendor | null;
  mailCode: string | null;
  service: string;
  startOn: string | null;
  endOn: string | null;
  amountCents: number;
  remainingCents: number;
  payments: {
    id: string;
    paymentNumber: string | null;
    paidOn: string | null;
    paymentType: string;
    costNotToExceedCents: number;
    actualCostCents: number;
    checkStatus: string | null;
    invoiceNumber: string;
    invoiceOn: string;
    serviceOn: string;
    amountCents: number;
    status: string;
    decisionNote: string | null;
    paymentMethod: string | null;
    storeReceiptId: string | null;
    reportable1099: boolean;
    type1099: string | null;
  }[];
}
type Paid = Authorized['payments'][number];
interface Invoice {
  vendorId: string;
  invoiceNumber: string;
  invoiceOn: string;
  serviceOn: string;
  amount: number | null;
  paymentMethod: string;
  storeReceiptId: string;
  reportable1099: boolean;
  type1099: string;
}

const STATUS: Record<string, string> = {
  submitted: 'Waiting for the fiscal supervisor',
  approved: 'Approved, waiting for the vendor run',
  returned: 'Returned',
  paid: 'Paid',
};

/**
 * Purchase payments (reference flow `pa-payment-approval`, FD 14; increment 46): the approved
 * purchase authorizations, what is left on each, and the vendor invoices paid against them. The
 * finance worker enters an invoice; the fiscal supervisor approves it; the vendor run pays it.
 */
@Component({
  selector: 'ccwis-purchase-payments',
  imports: [
    IconComponent,
    DashboardGridComponent,
    KpiRowComponent,
    KpiTilesComponent,
    ListRailComponent,
    FormsModule,
    AlertComponent,
    PageHeaderComponent,
    StatusChipComponent,
    DataGridComponent,
    TaxIdComponent,
    CheckStatusFormComponent,
    PurchasePaymentDialogComponent,
    DocumentsPanelComponent,
    PurchaseApprovalsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './purchase-payments.component.html',
  styleUrl: './finance.css',
})
export class PurchasePaymentsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  protected readonly items = signal<Authorized[]>([]);
  /** Increment 199: the list loaded, so its figures are real (not zeros after a failure). */
  protected readonly listed = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  /** Increment 196: the KPI strip over the list. */
  protected readonly figures = computed(() => purchaseFigures(this.items()));
  /** Increment 259 (look kit): invoice status tiles (choosing one narrows the cards), donut, alerts, recent. */
  protected readonly tiles = purchaseTiles<Authorized>();
  protected readonly chosen = signal<string | null>(null);
  protected readonly shown = computed(() => tileRows(this.items(), this.tiles, this.chosen()));
  protected readonly slices = computed(() => tileSlices(this.items(), this.tiles));
  private readonly returned = computed(() =>
    this.items().filter((a) => a.payments.some((p) => p.status === 'returned')),
  );
  protected readonly alerts = computed((): PriorityAlert[] => [
    ...(this.canEnter()
      ? alertWhen(
          this.returned().length,
          'returned',
          'Invoices returned',
          (n) => `${count(n, 'authorization')} with an invoice the fiscal supervisor returned.`,
        )
      : []),
    ...(this.session.can('finance.payment.approve', 'use')
      ? alertWhen(
          this.items()
            .flatMap((a) => a.payments)
            .filter((p) => p.status === 'submitted').length,
          'waiting',
          'Invoices waiting for approval',
          (n) => `${count(n, 'invoice')} to approve in the approval queue.`,
          { link: '/app/work/approvals' },
        )
      : []),
  ]);
  protected readonly recent = computed(() =>
    recentOf(
      this.items().flatMap((a) => a.payments.map((p) => ({ a, p }))),
      {
        key: ({ p }) => p.id,
        title: ({ p }) => p.paymentNumber ?? p.invoiceNumber,
        at: ({ p }) => p.invoiceOn,
        detail: ({ a, p }) => `${a.vendor} · ${this.label(p.status)} · invoice ${shortDate(p.invoiceOn)}`,
      },
    ),
  );
  private readonly doc = inject(DOCUMENT);
  protected jump(): void {
    this.chosen.set(null);
    const a = this.returned()[0];
    if (a) setTimeout(() => jumpTo(this.doc, 'pa-' + a.id));
  }
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly money = money;
  protected readonly statusOf = statusOf;
  protected readonly label = (s: string) => STATUS[s] ?? s;
  protected readonly canEnter = computed(() => this.session.can('finance.payment.use', 'use'));
  protected invoices: Record<string, Invoice> = {};
  /** Increment 186 (S1 r98): search by Vendor ID and Client ID. */
  protected vendorId = '';
  protected clientId = '';
  protected readonly paymentDialog = viewChild.required(PurchasePaymentDialogComponent);
  /** Increment 72: the active vendors an invoice can be paid to. */
  protected readonly vendors = signal<{ id: string; legalName: string; vendorNumber: string }[]>([]);

  /** Increment 82: the invoices on the shared grid. */
  protected readonly invoiceColumns: GridColumn<Paid>[] = [
    // Increment 186 (S1 r99, FD 14 image 15): Payment ID, Payment Date, Payment Type.
    { key: 'number', label: 'Payment ID', value: (p) => p.paymentNumber ?? '' },
    { key: 'paidOn', label: 'Payment date', value: (p) => shortDate(p.paidOn ?? '') },
    {
      key: 'type',
      label: 'Payment type',
      value: (p) => this.codes.label('finance-payment-type', p.paymentType),
    },
    { key: 'invoice', label: 'Invoice', value: (p) => p.invoiceNumber },
    { key: 'on', label: 'Invoice date', value: (p) => shortDate(p.invoiceOn), sortValue: (p) => p.invoiceOn },
    {
      key: 'service',
      label: 'Service delivered',
      value: (p) => shortDate(p.serviceOn),
      sortValue: (p) => p.serviceOn,
    },
    { key: 'cap', label: 'Cost not to exceed', align: 'end', value: (p) => money(p.costNotToExceedCents) },
    {
      key: 'amount',
      label: 'Actual cost',
      align: 'end',
      value: (p) => money(p.actualCostCents),
      sortValue: (p) => p.actualCostCents,
    },
    // Increment 168 (FD 14 image 8): Payment Method, Store Receipt ID, 1099.
    {
      key: 'method',
      label: 'Payment method',
      value: (p) => this.codes.label('pa-payment-method', p.paymentMethod),
    },
    { key: 'receipt', label: 'Store receipt', value: (p) => p.storeReceiptId ?? '' },
    {
      key: '1099',
      label: '1099',
      value: (p) => (p.reportable1099 ? this.codes.label('form-1099-type', p.type1099) : 'Not reportable'),
    },
    {
      key: 'status',
      label: 'Status',
      value: (p) =>
        this.label(p.status) + (p.status === 'returned' && p.decisionNote ? ': ' + p.decisionNote : ''),
    },
    {
      key: 'check',
      label: 'Check status',
      value: (p) => (p.checkStatus ? this.codes.label('check-status', p.checkStatus) : ''),
    },
  ];
  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load('pa-payment-method', 'form-1099-type', 'check-status', 'finance-payment-type');
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load();
  }

  protected async load(): Promise<void> {
    const q = new URLSearchParams();
    if (this.vendorId.trim()) q.set('vendorId', this.vendorId.trim());
    if (this.clientId.trim()) q.set('clientId', this.clientId.trim());
    try {
      this.items.set(await this.api.financeGet<Authorized[]>(`purchase-payments?${q}`));
      this.listed.set(true);
      if (this.canEnter())
        this.vendors.set(
          (
            await this.api.financeGet<
              { id: string; legalName: string; vendorNumber: string; status: string }[]
            >('vendors')
          ).filter((v) => v.status === 'active'),
        );
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  /** Increment 186 (S1 r100): the Payment Information window. */
  protected openPayment(pa: Authorized, p: Paid): void {
    this.paymentDialog().open({ ...pa, payment: p });
  }

  protected async checkStatusChanged(): Promise<void> {
    this.notice.set('Check status updated.');
    await this.load();
  }

  protected invoiceFor(id: string): Invoice {
    return (this.invoices[id] ??= {
      vendorId: '',
      invoiceNumber: '',
      invoiceOn: '',
      serviceOn: '',
      amount: null,
      paymentMethod: '',
      storeReceiptId: '',
      reportable1099: false,
      type1099: '',
    });
  }

  protected enter = async (pa: Authorized) => {
    const i = this.invoiceFor(pa.id);
    this.problem.set(null);
    this.notice.set('');
    this.busy.set(true);
    try {
      await this.api.financePost(`purchase-authorizations/${pa.id}/payments`, {
        ...(i.vendorId ? { vendorId: i.vendorId } : {}),
        invoiceNumber: i.invoiceNumber,
        invoiceOn: i.invoiceOn,
        serviceOn: i.serviceOn,
        amountCents: Math.round((i.amount ?? 0) * 100),
        paymentMethod: i.paymentMethod,
        ...(i.storeReceiptId.trim() ? { storeReceiptId: i.storeReceiptId } : {}),
        reportable1099: i.reportable1099,
        ...(i.reportable1099 && i.type1099 ? { type1099: i.type1099 } : {}),
      });
      delete this.invoices[pa.id];
      this.notice.set('Invoice sent to the fiscal supervisor.');
      await this.load();
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  };
}
