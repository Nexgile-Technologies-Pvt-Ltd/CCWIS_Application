import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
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
import { receivableFigures } from './finance-list-glance';
import { alertWhen, count, jumpTo, recentOf, tileSlices } from './finance-look';
import { receivableTiles } from './finance-list-tiles';
import { ListRailComponent } from './list-rail.component';

import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday, SessionService } from '../../core/session/session.service';
import { CodeLabels, statusOf } from '../../shared/labels';
import { ApproverSelectComponent } from './approver-select.component';
import { money } from './finance-page.component';

interface Receivable {
  id: string;
  receivableNumber: string | null;
  providerName: string;
  source: string;
  reason: string;
  note: string;
  notes?: string | null;
  originalCents: number;
  balanceCents: number;
  status: string;
  decisionNote: string | null;
  createdAt: string;
  originalPaymentType: string | null;
  collectionStatus: string | null;
  providerRefId: string;
  collections: {
    id: string;
    kind: string;
    amountCents: number;
    receivedOn: string;
    method: string;
    reference: string | null;
    status: string;
    reason: string | null;
    note: string | null;
    decisionNote: string | null;
  }[];
}
interface WriteOffDraft {
  approverId: string;
  amount: number | null;
  reason: string;
  note: string;
}
interface ReversalDraft {
  amount: number | null;
  reason: string;
  approverId: string;
  receiptId: string;
  note: string;
}
interface View {
  payees: { id: string; name: string }[];
  receivables: Receivable[];
}
interface ReceiptDraft {
  amount: number | null;
  receivedOn: string;
  method: string;
  reference: string;
  paymentType: string;
  note: string;
}
interface ProviderTotals {
  providerRefId: string;
  externalId: string;
  name: string;
  /** Increment 187 (S1 r143, FIN-AR-2). */
  tinMasked: string | null;
  mailCode: string | null;
  totalOverpaymentCents: number;
  totalBalanceCents: number;
  pendingApprovalCents: number;
}
interface OriginalPayment {
  type: string;
  id: string;
  clientName: string;
  paidOn: string;
  amountCents: number;
  serviceFrom: string;
  serviceTo: string;
}
const EMPTY_DRAFT = {
  providerRefId: '',
  reason: '',
  amount: null as number | null,
  note: '',
  notes: '',
  approverId: '',
  original: '',
  collectionStatus: '',
  identifiedOn: '',
};

const STATUS: Record<string, string> = {
  pending: 'Raised by a run waiting for approval',
  submitted: 'Waiting for the fiscal supervisor',
  open: 'Open',
  returned: 'Denied',
  collected: 'Collected',
  cancelled: 'Cancelled with its run',
  'written-off': 'Written off',
};
const COLLECTION: Record<string, string> = {
  pending: 'Waiting for the run',
  posted: 'Posted',
  voided: 'Voided',
  requested: 'Pending (waiting for the finance supervisor)',
  returned: 'Denied',
  reversed: 'Reversed',
};

/**
 * Accounts receivable (reference flows `manual-ar` and `add-receipt-overpayment-collection-history`,
 * FD 14; increment 60, Q48-1): what providers owe the agency, their collections, a new receivable for
 * the fiscal supervisor, and the receipts the finance worker records. Increment 73 (Q60-1): write-offs,
 * approved by the fiscal supervisor above the agency's amount, and reversals of receipts that did
 * not clear.
 */
@Component({
  selector: 'ccwis-receivables',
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
    RouterLink,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './receivables.component.html',
  styleUrl: './finance.css',
})
export class ReceivablesComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  protected readonly view = signal<View | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  /** Increment 196: the KPI strip over the list. */
  protected readonly figures = computed(() => receivableFigures(this.view()?.receivables ?? []));
  /** Increment 259 (look kit): status tiles (choosing one narrows the cards), donut, alerts, recent. */
  protected readonly tiles = computed(() => receivableTiles<Receivable>((s) => this.label(s)));
  protected readonly chosen = signal<string | null>(null);
  protected readonly shown = computed(() =>
    tileRows(this.view()?.receivables ?? [], this.tiles(), this.chosen()),
  );
  protected readonly slices = computed(() => tileSlices(this.view()?.receivables ?? [], this.tiles()));
  /** Receipts and reversals waiting for the finance supervisor, for the worker who records them. */
  protected readonly alerts = computed(() =>
    this.canEnter()
      ? alertWhen(
          this.pendingCollections().length,
          'pending',
          'Collections waiting for approval',
          (n) => `${count(n, 'collection')} pending with the finance supervisor.`,
        )
      : [],
  );
  private readonly pendingCollections = computed(() =>
    (this.view()?.receivables ?? []).filter((r) => r.collections.some((c) => c.status === 'requested')),
  );
  protected readonly recent = computed(() =>
    recentOf(this.view()?.receivables ?? [], {
      key: (r) => r.id,
      title: (r) => r.receivableNumber ?? 'New receivable',
      at: (r) => r.createdAt,
      detail: (r) => `${this.label(r.status)} · raised ${shortDate(r.createdAt)}`,
    }),
  );
  private readonly doc = inject(DOCUMENT);
  protected jump(): void {
    this.chosen.set(null);
    const r = this.pendingCollections()[0];
    if (r) setTimeout(() => jumpTo(this.doc, 'ar-' + r.id));
  }
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly money = money;
  protected readonly statusOf = statusOf;
  protected readonly label = (s: string) => STATUS[s] ?? s;
  protected readonly collectionLabel = (s: string) => COLLECTION[s] ?? s;
  protected readonly canEnter = computed(() => this.session.can('finance.payment.use', 'use'));
  protected readonly today = agencyToday();
  protected draft = { ...EMPTY_DRAFT };
  /** UI refresh phase 2: the required fields still empty in New receivable (mirrors the submit rule). */
  protected receivableMissing(): string[] {
    const d = this.draft;
    return [
      !d.providerRefId && 'Provider',
      !d.collectionStatus && 'Collection status',
      !d.reason && 'Receivable type',
      !d.amount && 'Amount owed',
      !d.note.trim() && 'Reason',
    ].filter((x): x is string => !!x);
  }
  protected receipts: Record<string, ReceiptDraft> = {};
  protected writeOffs: Record<string, WriteOffDraft> = {};
  protected reversals: Record<string, ReversalDraft> = {};

  /** Increment 82: the collections on the shared grid. */
  protected readonly collectionColumns: GridColumn<Receivable['collections'][number]>[] = [
    { key: 'date', label: 'Date', value: (c) => shortDate(c.receivedOn), sortValue: (c) => c.receivedOn },
    { key: 'kind', label: 'Collection', value: (c) => this.collectionKind(c) },
    {
      key: 'amount',
      label: 'Amount',
      align: 'end',
      value: (c) => money(c.amountCents),
      sortValue: (c) => c.amountCents,
    },
    {
      key: 'reference',
      label: 'Reference',
      value: (c) => [c.reference ?? c.note ?? '', c.decisionNote ?? ''].filter(Boolean).join(' · '),
    },
    {
      key: 'status',
      label: 'Status',
      value: (c) => this.collectionLabel(c.status),
    },
  ];
  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load(
        'receivable-reason',
        'receipt-method',
        'receivable-write-off-reason',
        'receipt-reversal-reason',
        'collection-status',
        'receivable-payment-type',
      );
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      this.view.set(await this.api.financeGet<View>('receivables'));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected receiptFor(id: string): ReceiptDraft {
    return (this.receipts[id] ??= {
      amount: null,
      receivedOn: '',
      method: '',
      reference: '',
      paymentType: this.view()?.receivables.find((r) => r.id === id)?.originalPaymentType ?? '',
      note: '',
    });
  }

  protected writeOffFor(id: string): WriteOffDraft {
    return (this.writeOffs[id] ??= { amount: null, reason: '', note: '', approverId: '' });
  }

  protected reversalFor(id: string): ReversalDraft {
    return (this.reversals[id] ??= { receiptId: '', amount: null, reason: '', note: '', approverId: '' });
  }

  protected postedReceipts(r: Receivable) {
    return r.collections.filter((c) => c.kind === 'receipt' && c.status === 'posted');
  }

  protected waitingWriteOff(r: Receivable): boolean {
    return r.collections.some((c) => c.kind === 'write-off' && c.status === 'requested');
  }

  protected collectionKind(c: Receivable['collections'][number]): string {
    if (c.kind === 'offset') return 'Offset from a payment run';
    if (c.kind === 'write-off')
      return 'Write-off · ' + this.codes.label('receivable-write-off-reason', c.reason ?? '');
    if (c.kind === 'reversal')
      return 'Reversal · ' + this.codes.label('receipt-reversal-reason', c.reason ?? '');
    return this.codes.label('receipt-method', c.method);
  }

  protected writeOff = (r: Receivable) =>
    this.run(async () => {
      const d = this.writeOffFor(r.id);
      const res = (await this.api.financePost(`receivables/${r.id}/write-offs`, {
        amountCents: Math.round((d.amount ?? 0) * 100),
        reason: d.reason,
        note: d.note,
        ...(d.approverId ? { approverId: d.approverId } : {}),
      })) as { needsApproval: boolean };
      delete this.writeOffs[r.id];
      return res.needsApproval ? 'Write-off sent to the finance supervisor.' : 'Written off.';
    });

  /** Increment 168 (S1 Fin021): a partial or full amount, a coded reason, for the supervisor's approval. */
  protected reverse = (r: Receivable) =>
    this.run(async () => {
      const d = this.reversalFor(r.id);
      await this.api.financePost(`receivables/${r.id}/receipts/${d.receiptId}/reverse`, {
        amountCents: Math.round((d.amount ?? 0) * 100),
        reason: d.reason,
        ...(d.note.trim() ? { note: d.note } : {}),
        ...(d.approverId ? { approverId: d.approverId } : {}),
      });
      delete this.reversals[r.id];
      return 'Reversal sent for approval; the balance changes when it is approved.';
    });

  /** Increment 169 (S1 r125, r143): the provider search with each provider's totals. */
  protected readonly providers = signal<ProviderTotals[] | null>(null);
  protected search = '';
  protected findProviders = async () => {
    try {
      this.providers.set(
        await this.api.financeGet<ProviderTotals[]>(
          `receivables/providers?search=${encodeURIComponent(this.search.trim())}`,
        ),
      );
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  };

  /** Increment 169 (S1 r129-130, "Select Original Payment"): the provider's paid payments. */
  protected readonly originals = signal<OriginalPayment[]>([]);
  protected async providerChosen(id: string): Promise<void> {
    this.draft.providerRefId = id;
    this.draft.original = '';
    this.originals.set([]);
    if (!id) return;
    try {
      this.originals.set(
        await this.api.financeGet<OriginalPayment[]>(`receivables/providers/${id}/original-payments`),
      );
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected create = () =>
    this.run(async () => {
      const d = this.draft;
      const original = this.originals().find((o) => `${o.type}|${o.id}` === d.original);
      await this.api.financePost('receivables', {
        providerRefId: d.providerRefId,
        reason: d.reason,
        note: d.note,
        ...(d.notes.trim() ? { notes: d.notes } : {}),
        amountCents: Math.round((d.amount ?? 0) * 100),
        collectionStatus: d.collectionStatus,
        ...(d.identifiedOn ? { identifiedOn: d.identifiedOn } : {}),
        ...(original ? { originalPaymentType: original.type, originalPaymentId: original.id } : {}),
        ...(d.approverId ? { approverId: d.approverId } : {}),
      });
      this.draft = { ...EMPTY_DRAFT };
      this.originals.set([]);
      return 'Receivable sent to the finance supervisor.';
    });

  protected receipt = (r: Receivable) =>
    this.run(async () => {
      const d = this.receiptFor(r.id);
      await this.api.financePost(`receivables/${r.id}/receipts`, {
        amountCents: Math.round((d.amount ?? 0) * 100),
        receivedOn: d.receivedOn,
        method: d.method,
        paymentType: d.paymentType,
        ...(d.reference.trim() ? { reference: d.reference } : {}),
        ...(d.note.trim() ? { note: d.note } : {}),
      });
      delete this.receipts[r.id];
      return 'Receipt recorded.';
    });

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.notice.set('');
    this.busy.set(true);
    try {
      this.notice.set(await work());
      await this.load();
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
