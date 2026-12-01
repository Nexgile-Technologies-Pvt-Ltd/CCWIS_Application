import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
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
  type StripItem,
} from '@ccwis/design/angular';
import { paidFigures } from './finance-list-glance';
import { alertWhen, count, jumpTo, recentOf, tileSlices } from './finance-look';
import { checkStatusTiles } from './finance-list-tiles';
import { ListRailComponent } from './list-rail.component';

import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { CodeLabels, statusOf } from '../../shared/labels';
import { ApproverSelectComponent } from './approver-select.component';
import { money } from './finance-page.component';
import { CheckStatusFormComponent, type PayeeVendor, TaxIdComponent } from './payables-parts';

interface PaidAncillary {
  id: string;
  paymentNumber: string | null;
  caseNumber: string;
  clientId: string;
  clientName: string;
  providerId: string;
  providerName: string;
  payee: PayeeVendor | null;
  mailCode: string | null;
  paymentType: string;
  fromOn: string;
  toOn: string;
  paidOn: string | null;
  checkStatus: string | null;
  amountCents: number;
  offsetCents: number;
  netCents: number;
  adjustments: {
    id: string;
    paymentNumber: string | null;
    paidOn: string | null;
    manual: boolean;
    amountCents: number;
    reason: string;
    note: string;
    status: string;
    decisionNote: string | null;
    serviceFrom: string | null;
    serviceTo: string | null;
    serviceStructure: string | null;
    reportable1099: boolean;
    type1099: string | null;
    pendingApproval: { id: string; version: number } | null;
  }[];
}
interface Page {
  items: PaidAncillary[];
  total: number;
  page: number;
  pageSize: number;
}
type Adjustment = PaidAncillary['adjustments'][number];
interface Draft {
  direction: 'supplement' | 'recovery' | '';
  amount: number | null;
  reason: string;
  note: string;
  serviceFrom: string;
  serviceTo: string;
  approverId: string;
  serviceStructure: string;
  reportable1099: boolean;
  type1099: string;
}

/** Increment 168: adjustments before it used the older reasons (code table `adjustment-reason`). */
const CJAMS_REASONS = ['change-in-dates', 'error-correction'];
const reasonTable = (reason: string) =>
  CJAMS_REASONS.includes(reason) ? 'ancillary-adjustment-reason' : 'adjustment-reason';

const STATUS: Record<string, string> = {
  submitted: 'Waiting for the fiscal supervisor',
  approved: 'Approved, waiting for the ancillary run',
  returned: 'Returned',
  settled: 'Paid',
};
const SEARCH_FIELDS = ['paymentId', 'tin', 'vendorId', 'vendorName', 'clientId', 'clientName'] as const;

/**
 * Ancillary payment adjustments (reference flow `ancillary-payment-adjustment`, FD 14; increment 48;
 * increment 186: S1 Fin014/Fin015, FD 14 image 11): the search by Payment ID, FEIN/Tax ID, Vendor ID,
 * Vendor Name, Client ID and Client Name (paged), each paid provider expense with its payee and check
 * status, its adjustments as payments of their own (Adjustment Payment ID, date, status, Manual) with
 * approve or deny on the row, and the supplement or recovery the finance worker enters.
 */
@Component({
  selector: 'ccwis-ancillary-adjustments',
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
    ApproverSelectComponent,
    TaxIdComponent,
    CheckStatusFormComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ancillary-adjustments.component.html',
  styleUrl: './finance.css',
})
export class AncillaryAdjustmentsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  protected readonly result = signal<Page>({ items: [], total: 0, page: 1, pageSize: 50 });
  protected readonly items = computed(() => this.result().items);
  protected readonly pages = computed(() =>
    Math.max(1, Math.ceil(this.result().total / this.result().pageSize)),
  );
  /** Increment 199: the list loaded, so its figures are real (not zeros after a failure). */
  protected readonly listed = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  /**
   * Increment 196: the KPI strip over the list. Increment 199: the list is paged (50 a page), so the
   * total is the server's `total`, and the other figures say they count this page only.
   */
  protected readonly figures = computed((): StripItem[] => {
    const [page, ...rest] = paidFigures(this.items(), 'Paid expenses on this page');
    return [
      { key: 'all', label: 'Paid expenses', value: this.result().total, tone: 'neutral', icon: 'payments' },
      ...(page ? [page] : []),
      ...rest.map((f) => ({ ...f, label: `${f.label} (this page)` })),
    ];
  });
  /** Increment 259 (look kit): the check status tiles; choosing one narrows the cards on this page. */
  protected readonly tiles = computed(() =>
    checkStatusTiles<PaidAncillary>(this.codes.options('check-status')),
  );
  protected readonly chosen = signal<string | null>(null);
  protected readonly shown = computed(() => tileRows(this.items(), this.tiles(), this.chosen()));
  protected readonly slices = computed(() => tileSlices(this.items(), this.tiles()));
  /** Increment 259: the rail's alerts, only for what this user acts on (approvers decide, workers redo). */
  protected readonly alerts = computed((): PriorityAlert[] => {
    const adjustments = this.items().flatMap((p) => p.adjustments);
    return [
      ...(this.canDecide()
        ? alertWhen(
            adjustments.filter((a) => a.pendingApproval).length,
            'decide',
            'Adjustments waiting for your decision',
            (n) => `${count(n, 'adjustment')} on this page to approve or deny.`,
          )
        : []),
      ...(this.canEnter()
        ? alertWhen(
            adjustments.filter((a) => a.status === 'returned').length,
            'returned',
            'Adjustments denied',
            (n) => `${count(n, 'adjustment')} on this page came back with a note.`,
          )
        : []),
    ];
  });
  /** Increment 259: the three payments on this page paid last. */
  protected readonly recent = computed(() =>
    recentOf(this.items(), {
      key: (p) => p.id,
      title: (p) => p.paymentNumber ?? p.providerName,
      at: (p) => p.paidOn,
      detail: (p) => `${p.providerName} · paid ${shortDate(p.paidOn ?? '')}`,
    }),
  );
  private readonly doc = inject(DOCUMENT);
  /** A rail alert moves to the first card it counts. */
  protected jump(key: string): void {
    this.chosen.set(null);
    const p = this.items().find((x) =>
      x.adjustments.some((a) => (key === 'decide' ? a.pendingApproval : a.status === 'returned')),
    );
    if (p) setTimeout(() => jumpTo(this.doc, 'an-' + p.id));
  }
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly money = money;
  protected readonly statusOf = statusOf;
  protected readonly label = (s: string) => STATUS[s] ?? s;
  protected readonly canEnter = computed(() => this.session.can('finance.payment.use', 'use'));
  protected readonly canDecide = computed(() => this.session.can('finance.payment.approve', 'use'));
  protected readonly search: Record<(typeof SEARCH_FIELDS)[number], string> = {
    paymentId: '',
    tin: '',
    vendorId: '',
    vendorName: '',
    clientId: '',
    clientName: '',
  };
  protected drafts: Record<string, Draft> = {};
  protected decisionNotes: Record<string, string> = {};

  /** The grid columns of each payment, built once per load. */
  protected readonly columns = computed(
    () => new Map(this.items().map((p) => [p.id, this.adjustmentColumns(p)] as const)),
  );

  /** Increment 186 (S1 r120): the Ancillary Payments Adjustment grid. */
  private adjustmentColumns(p: PaidAncillary): GridColumn<Adjustment>[] {
    return [
      { key: 'original', label: 'Original payment ID', value: () => p.paymentNumber ?? '' },
      { key: 'originalOn', label: 'Original payment date', value: () => shortDate(p.paidOn ?? '') },
      { key: 'number', label: 'Adjustment payment ID', value: (a) => a.paymentNumber ?? '' },
      { key: 'clientId', label: 'Client ID', value: () => p.clientId },
      { key: 'client', label: 'Client name', value: () => p.clientName },
      {
        key: 'amount',
        label: 'Net amount',
        align: 'end',
        value: (a) =>
          a.amountCents < 0 ? 'Recovery ' + money(-a.amountCents) : 'Supplement ' + money(a.amountCents),
        sortValue: (a) => a.amountCents,
      },
      { key: 'paidOn', label: 'Payment date', value: (a) => shortDate(a.paidOn ?? '') },
      {
        key: 'status',
        label: 'Payment status',
        value: (a) =>
          this.label(a.status) + (a.status === 'returned' && a.decisionNote ? ': ' + a.decisionNote : ''),
      },
      { key: 'manual', label: 'Manual', value: (a) => (a.manual ? 'Yes' : 'No') },
      { key: 'reason', label: 'Reason', value: (a) => this.codes.label(reasonTable(a.reason), a.reason) },
      {
        key: 'structure',
        label: 'Service/Structure',
        value: (a) => this.codes.label('ancillary-payment-type', a.serviceStructure ?? ''),
      },
      {
        key: 'service',
        label: 'Service dates',
        value: (a) => (a.serviceTo ? `${shortDate(a.serviceFrom ?? '')} to ${shortDate(a.serviceTo)}` : ''),
      },
      { key: 'note', label: 'Note', value: (a) => a.note },
    ];
  }

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load(
        'ancillary-payment-type',
        'adjustment-reason',
        'ancillary-adjustment-reason',
        'check-status',
        'form-1099-type',
      );
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load(1);
  }

  protected async load(page: number): Promise<void> {
    const q = new URLSearchParams();
    for (const k of SEARCH_FIELDS) if (this.search[k].trim()) q.set(k, this.search[k].trim());
    q.set('page', String(page));
    try {
      this.result.set(await this.api.financeGet<Page>(`ancillary-payments/paid?${q}`));
      this.listed.set(true);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected pending(p: PaidAncillary): Adjustment[] {
    return p.adjustments.filter((a) => a.pendingApproval);
  }

  /** Increment 186 (S1 r120-121): approve or deny the adjustment on its row. */
  protected async decide(a: Adjustment, decision: 'approve' | 'return'): Promise<void> {
    if (!a.pendingApproval) return;
    this.problem.set(null);
    this.busy.set(true);
    try {
      await this.api.decideApproval(
        a.pendingApproval,
        decision,
        this.decisionNotes[a.id]?.trim() || undefined,
      );
      this.notice.set(decision === 'approve' ? 'Adjustment approved.' : 'Adjustment denied.');
      await this.load(this.result().page);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }

  /** Increment 168 (FD 14 image 11): the service dates start as the payment's own. */
  protected draftFor(p: PaidAncillary): Draft {
    return (this.drafts[p.id] ??= {
      direction: '',
      amount: null,
      reason: '',
      note: '',
      serviceFrom: p.fromOn,
      serviceTo: p.toOn,
      approverId: '',
      serviceStructure: p.paymentType,
      reportable1099: false,
      type1099: '',
    });
  }

  protected async checkStatusChanged(): Promise<void> {
    this.notice.set('Check status updated.');
    await this.load(this.result().page);
  }

  protected enter = async (p: PaidAncillary) => {
    const d = this.draftFor(p);
    this.problem.set(null);
    this.notice.set('');
    this.busy.set(true);
    try {
      await this.api.financePost(`ancillary-payments/${p.id}/adjustments`, {
        direction: d.direction,
        amountCents: Math.round((d.amount ?? 0) * 100),
        reason: d.reason,
        note: d.note,
        serviceStructure: d.serviceStructure,
        reportable1099: d.reportable1099,
        ...(d.reportable1099 && d.type1099 ? { type1099: d.type1099 } : {}),
        ...(d.serviceFrom ? { serviceFrom: d.serviceFrom } : {}),
        ...(d.serviceTo ? { serviceTo: d.serviceTo } : {}),
        ...(d.approverId ? { approverId: d.approverId } : {}),
      });
      delete this.drafts[p.id];
      this.notice.set('Adjustment sent to the finance supervisor.');
      await this.load(this.result().page);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  };
}
