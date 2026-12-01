import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  type OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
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
} from '@ccwis/design/angular';
import { paidFigures } from './finance-list-glance';
import { alertWhen, count, jumpTo, tileSlices } from './finance-look';
import { checkStatusTiles } from './finance-list-tiles';
import { ListRailComponent } from './list-rail.component';

import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday, SessionService } from '../../core/session/session.service';
import { CodeLabels, statusOf } from '../../shared/labels';
import { money } from './finance-page.component';
import { CheckStatusFormComponent, type PayeeVendor, TaxIdComponent } from './payables-parts';
import { PaymentStatementDialogComponent } from './payment-statement-dialog.component';

interface PaidMaintenance {
  id: string;
  paymentNumber: string | null;
  detailNumber: string | null;
  caseNumber: string;
  childName: string;
  clientId: string;
  childPersonId: string;
  providerRefId: string;
  providerId: string;
  providerName: string;
  payee: PayeeVendor | null;
  mailCode: string | null;
  paymentType: string;
  status: string;
  checkStatus: string | null;
  serviceFrom: string;
  serviceTo: string;
  days: number;
  fundingSource: string;
  amountCents: number;
  offsetCents: number;
  netPaidCents: number;
  netCents: number;
  adjustments: {
    id: string;
    amountCents: number;
    reason: string;
    note: string;
    status: string;
    decisionNote: string | null;
  }[];
}
type Adjustment = PaidMaintenance['adjustments'][number];
/** One provider payment (Payment ID) and its lines. */
interface ProviderPayment {
  paymentNumber: string;
  serviceFrom: string;
  serviceTo: string;
  paymentType: string;
  status: string;
  checkStatus: string | null;
  grossCents: number;
  offsetCents: number;
  netCents: number;
}
interface Payee {
  providerRefId: string;
  providerId: string;
  providerName: string;
  payee: PayeeVendor | null;
  mailCode: string | null;
  payments: ProviderPayment[];
  lines: PaidMaintenance[];
}
interface Draft {
  direction: 'supplement' | 'recovery' | '';
  amount: number | null;
  reason: string;
  note: string;
}

const STATUS: Record<string, string> = {
  submitted: 'Waiting for the fiscal supervisor',
  approved: 'Approved, waiting for the maintenance run',
  returned: 'Returned',
  settled: 'Settled',
};

/** The month before this one in the agency's time zone, as YYYY-MM. */
function lastMonth(): string {
  const [y, m] = agencyToday().slice(0, 7).split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** Increment 186 (S1 r89-90): lines grouped per payee, then per Payment ID. */
export function groupByPayee(lines: readonly PaidMaintenance[]): Payee[] {
  const payees = new Map<string, Payee>();
  for (const l of lines) {
    const p = payees.get(l.providerRefId) ?? {
      providerRefId: l.providerRefId,
      providerId: l.providerId,
      providerName: l.providerName,
      payee: l.payee,
      mailCode: l.mailCode,
      payments: [],
      lines: [],
    };
    payees.set(l.providerRefId, p);
    p.lines.push(l);
    const number = l.paymentNumber ?? l.id;
    let pay = p.payments.find((x) => x.paymentNumber === number);
    if (!pay) {
      pay = { ...l, paymentNumber: number, grossCents: 0, offsetCents: 0, netCents: 0 };
      p.payments.push(pay);
    }
    pay.serviceFrom = pay.serviceFrom < l.serviceFrom ? pay.serviceFrom : l.serviceFrom;
    pay.serviceTo = pay.serviceTo > l.serviceTo ? pay.serviceTo : l.serviceTo;
    pay.grossCents += l.amountCents;
    pay.offsetCents += l.offsetCents;
    pay.netCents += l.netPaidCents;
  }
  return [...payees.values()];
}

/**
 * Maintenance payments (increment 59, Q48-2; increment 186: S1 Fin012, FD 14 image 6). The search by
 * payment month, Provider ID and Client ID; per payee the Provider ID, name, mail code and masked tax
 * id; per Payment ID the service period, type, status, gross, offset and net, the View Payment
 * window and Update Check Status; per child the supplement or recovery the finance worker enters for
 * the fiscal supervisor. The next maintenance run settles approved adjustments.
 */
@Component({
  selector: 'ccwis-maintenance-adjustments',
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
    PaymentStatementDialogComponent,
    RouterLink,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './maintenance-adjustments.component.html',
  styleUrl: './finance.css',
})
export class MaintenanceAdjustmentsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  protected readonly items = signal<PaidMaintenance[] | null>(null);
  /** Increment 259 (look kit): check status tiles; choosing one narrows the payees to those months. */
  protected readonly tiles = computed(() =>
    checkStatusTiles<PaidMaintenance>(this.codes.options('check-status')),
  );
  protected readonly chosen = signal<string | null>(null);
  protected readonly payees = computed(() =>
    groupByPayee(tileRows(this.items() ?? [], this.tiles(), this.chosen())),
  );
  protected readonly slices = computed(() => tileSlices(this.items() ?? [], this.tiles()));
  /** Increment 259: adjustments that came back (the worker enters them again). */
  protected readonly alerts = computed(() =>
    this.canEnter()
      ? alertWhen(
          (this.items() ?? []).flatMap((l) => l.adjustments).filter((a) => a.status === 'returned').length,
          'returned',
          'Adjustments returned',
          (n) => `${count(n, 'adjustment')} came back from the fiscal supervisor.`,
        )
      : [],
  );
  private readonly doc = inject(DOCUMENT);
  /** A rail alert moves to the first child line it counts. */
  protected jump(): void {
    this.chosen.set(null);
    const l = (this.items() ?? []).find((x) => x.adjustments.some((a) => a.status === 'returned'));
    if (l) setTimeout(() => jumpTo(this.doc, 'mt-' + l.id));
  }
  protected readonly problem = signal<ApiProblem | null>(null);
  /** Increment 196: the KPI strip over the list. */
  protected readonly figures = computed(() => paidFigures(this.items() ?? [], 'Paid months'));
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly money = money;
  protected readonly statusOf = statusOf;
  protected readonly label = (s: string) => STATUS[s] ?? s;
  protected readonly canEnter = computed(() => this.session.can('finance.payment.use', 'use'));
  protected readonly statement = viewChild.required(PaymentStatementDialogComponent);
  protected month = lastMonth();
  protected providerId = '';
  protected clientId = '';
  protected drafts: Record<string, Draft> = {};

  /** Increment 82: the adjustments on the shared grid. */
  protected readonly adjustmentColumns: GridColumn<Adjustment>[] = [
    {
      key: 'amount',
      label: 'Adjustment',
      align: 'end',
      value: (a) =>
        a.amountCents < 0 ? 'Recovery ' + money(-a.amountCents) : 'Supplement ' + money(a.amountCents),
      sortValue: (a) => a.amountCents,
    },
    { key: 'reason', label: 'Reason', value: (a) => this.codes.label('adjustment-reason', a.reason) },
    { key: 'note', label: 'Note', value: (a) => a.note },
    {
      key: 'status',
      label: 'Status',
      value: (a) =>
        this.label(a.status) + (a.status === 'returned' && a.decisionNote ? ': ' + a.decisionNote : ''),
    },
  ];
  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load('adjustment-reason', 'funding-source', 'check-status', 'finance-payment-type');
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load();
  }

  /** Increment 185: each load's number; only the latest one shows (the month chosen last wins). */
  private loads = 0;
  protected async load(): Promise<void> {
    const seq = ++this.loads;
    this.problem.set(null);
    const q = new URLSearchParams();
    if (this.month) q.set('month', this.month);
    if (this.providerId.trim()) q.set('providerId', this.providerId.trim());
    if (this.clientId.trim()) q.set('clientId', this.clientId.trim());
    try {
      const rows = await this.api.financeGet<PaidMaintenance[]>(`maintenance-payments/paid?${q}`);
      if (seq === this.loads) this.items.set(rows);
    } catch (err) {
      if (seq === this.loads) this.problem.set(toProblem(err));
    }
  }

  protected statusLabel(s: string): string {
    return s === 'approved' ? 'Paid' : s;
  }

  protected async checkStatusChanged(): Promise<void> {
    this.notice.set('Check status updated.');
    await this.load();
  }

  protected draftFor(id: string): Draft {
    return (this.drafts[id] ??= { direction: '', amount: null, reason: '', note: '' });
  }

  protected enter = async (p: PaidMaintenance) => {
    const d = this.draftFor(p.id);
    this.problem.set(null);
    this.notice.set('');
    this.busy.set(true);
    try {
      await this.api.financePost(`maintenance-payments/${p.id}/adjustments`, {
        direction: d.direction,
        amountCents: Math.round((d.amount ?? 0) * 100),
        reason: d.reason,
        note: d.note,
      });
      delete this.drafts[p.id];
      this.notice.set('Adjustment sent to the fiscal supervisor.');
      await this.load();
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  };
}
