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
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';

export interface PurchaseFormChoices {
  vendors: {
    id: string;
    legalName: string;
    vendorNumber: string;
    address: string;
    /** Demo validation of video 15 (OOH-42): the linked placement provider, when the vendor is one. */
    providerRefId?: string | null;
  }[];
  serviceLogs: {
    id: string;
    service: string;
    provider: string | null;
    plannedStart: string;
    /** OOH-42: the entry's clients and the vendor's provider, carried into the request. */
    personIds?: readonly string[];
    providerId?: string | null;
  }[];
  planActions: { id: string; text: string }[];
  defaultSupervisorNote: string;
  fiscalCategoryAtRequest: boolean;
}
export interface PurchaseFormChild {
  personId: string;
  name: string;
}

const EMPTY = {
  childPersonId: '',
  planItemId: '',
  serviceLogId: '',
  vendorId: '',
  fiscalCategory: '',
  service: '',
  amount: null as number | null,
  neededOn: '',
  startOn: '',
  endOn: '',
  justification: '',
  supervisorNote: '',
};

/**
 * Increment 238 (OOH-42, part B13): "Add new purchase authorization" — Vendor Name and Vendor #,
 * Fiscal Category Code*, Authorization ID (issued when saved), Start Date* and End Date*,
 * "$ Cost not to exceed*", the read-only Funding and Payment Approval Status, the justification and
 * the note to the case supervisor (pre-filled from the agency's default). SAVE keeps it (invoices
 * are added to the saved request); Send for approval sends it to the case supervisor.
 */
@Component({
  selector: 'ccwis-purchase-request-form',
  imports: [IconComponent, FormsModule, AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './purchase-request-form.component.html',
  styleUrl: './purchase-request-form.component.css',
})
export class PurchaseRequestFormComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly caseId = input.required<string>();
  readonly choices = input.required<PurchaseFormChoices>();
  readonly children = input<PurchaseFormChild[]>([]);
  /** Increment 186 (FIN-PA-1): the service log entry the worker asked a purchase for. */
  readonly serviceLogId = input<string | null>(null);
  /** Emits the status words once saved or sent (e.g. "Forwarded to case supervisor"). */
  readonly done = output<string>();

  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected draft = { ...EMPTY };
  protected readonly vendorNumber = signal('');
  protected readonly address = signal('');
  protected readonly ready = computed(() => this.choices().vendors.length > 0);

  async ngOnInit(): Promise<void> {
    this.reset();
    await this.codes.load('fiscal-category');
  }

  private reset(): void {
    this.draft = { ...EMPTY, supervisorNote: this.choices().defaultSupervisorNote };
    const log = this.choices().serviceLogs.find((l) => l.id === this.serviceLogId());
    if (log) {
      // OOH-42: the Authorization link carries the client and the vendor of the service log entry.
      const clients = (log.personIds ?? []).filter((id) => this.children().some((c) => c.personId === id));
      const vendors = this.choices().vendors;
      const vendor =
        (log.providerId ? vendors.find((v) => v.providerRefId === log.providerId) : undefined) ??
        (log.provider ? vendors.find((v) => v.legalName === log.provider) : undefined);
      this.draft = {
        ...this.draft,
        serviceLogId: log.id,
        service: log.service,
        childPersonId: clients.length === 1 ? clients[0]! : '',
        vendorId: vendor?.id ?? '',
      };
    }
    this.vendorChanged();
  }

  protected vendorChanged(): void {
    const v = this.choices().vendors.find((x) => x.id === this.draft.vendorId);
    this.vendorNumber.set(v?.vendorNumber ?? '');
    this.address.set(v?.address ?? '');
  }

  protected complete(): boolean {
    const d = this.draft;
    return Boolean(
      d.service.trim() &&
      d.vendorId &&
      d.amount &&
      d.startOn &&
      d.endOn &&
      (d.fiscalCategory || !this.choices().fiscalCategoryAtRequest),
    );
  }

  protected async send(save: boolean): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    const d = this.draft;
    try {
      const r = (await this.api.financePost(`cases/${this.caseId()}/purchase-authorizations`, {
        ...(d.childPersonId ? { childPersonId: d.childPersonId } : {}),
        ...(d.planItemId ? { planItemId: d.planItemId } : {}),
        ...(d.serviceLogId ? { serviceLogId: d.serviceLogId } : {}),
        ...(d.fiscalCategory ? { fiscalCategory: d.fiscalCategory } : {}),
        vendorId: d.vendorId,
        service: d.service,
        amountCents: Math.round((d.amount ?? 0) * 100),
        ...(d.neededOn ? { neededOn: d.neededOn } : {}),
        startOn: d.startOn,
        endOn: d.endOn,
        ...(d.justification.trim() ? { justification: d.justification } : {}),
        ...(d.supervisorNote.trim() ? { supervisorNote: d.supervisorNote } : {}),
        ...(save ? { save: true } : {}),
      })) as { statusLabel: string; authorizationNumber: string | null };
      this.reset();
      this.done.emit(
        save
          ? `Purchase authorization ${r.authorizationNumber ?? ''} saved. Add its invoices, then send it for approval.`
          : `Purchase authorization ${r.authorizationNumber ?? ''}: ${r.statusLabel}.`,
      );
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
