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
import { EmptyStateComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { agencyToday } from '../../core/session/session.service';
import type { ServiceCaseView } from '../../core/api/casework-types';
import { toProblem } from '../../core/api/api';
import { CodeLabels, personName } from '../../shared/labels';
import {
  emptyDraft,
  fromLog,
  type LogRow,
  type ProviderRow,
  type ServiceLogView,
  toBody,
} from './service-log.model';

/**
 * The service log (increment 93; increment 237: OOH-41 and B13). Vendor services (paid) or Agency
 * provided (unpaid). Choose the client, then NEW SERVICE: search the provider by name or service type
 * and Select; the program name is the client's program assignment; the date referred is set when it
 * is added; Frequency*, Duration* and the estimated begin and end (which may not overlap the same
 * service of the client); actual begin and end and the Service End Reason follow with Update. The
 * grid is PROVIDER ID / PROVIDER NAME / SERVICE / PURCHASE AUTHORIZATION / ACTUAL BEGIN DATE / ACTUAL
 * END DATE / ACTIONS. CJAMS closes a case only when every service log has its actual start and end.
 */
@Component({
  selector: 'ccwis-service-log',
  imports: [IconComponent, FormsModule, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './service-log.component.html',
  styles: `
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      align-items: flex-end;
    }
    .grow {
      flex: 1 1 14rem;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
  `,
})
export class ServiceLogComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly editable = input(false);
  readonly changed = output<string>();
  /** Increment 186 (FIN-PA-1): a purchase authorization for a logged vendor service (Service ID). */
  readonly purchase = output<string>();

  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly view = signal<ServiceLogView | null>(null);
  /** Service log id → its purchase authorization (number or status), from finance. */
  protected readonly authorizations = signal<Record<string, string>>({});
  protected readonly kind = signal<'vendor' | 'agency'>('vendor');
  protected readonly client = signal('');
  protected readonly open = signal(false);
  protected readonly editing = signal<LogRow | null>(null);
  protected readonly found = signal<ProviderRow[] | null>(null);
  protected readonly selected = signal<ProviderRow | null>(null);
  protected readonly date = shortDate;
  protected readonly name = personName;
  protected readonly today = agencyToday();
  protected search = { name: '', serviceType: '' };
  protected draft = emptyDraft();

  protected readonly rows = computed(() =>
    (this.view()?.logs ?? []).filter(
      (l) => l.kind === this.kind() && (!this.client() || l.personIds.includes(this.client())),
    ),
  );
  protected readonly programs = computed(() =>
    (this.view()?.programs ?? []).filter((p) => !this.client() || p.personId === this.client()),
  );

  constructor() {
    for (const t of ['service-log-service-type', 'service-end-reason']) void this.codes.load(t);
  }

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  protected setKind(kind: 'vendor' | 'agency'): void {
    this.kind.set(kind);
    this.cancel();
  }

  protected start(): void {
    this.editing.set(null);
    this.selected.set(null);
    this.found.set(null);
    this.draft = emptyDraft();
    this.draft.programAssignmentId = this.programs().length === 1 ? this.programs()[0]!.id : '';
    this.open.set(true);
  }

  protected edit(l: LogRow): void {
    this.editing.set(l);
    this.draft = fromLog(l);
    this.open.set(true);
  }

  protected cancel(): void {
    this.open.set(false);
    this.editing.set(null);
    this.problem.set('');
  }

  protected async find(): Promise<void> {
    const q = new URLSearchParams();
    if (this.search.name.trim()) q.set('name', this.search.name.trim());
    if (this.search.serviceType) q.set('serviceType', this.search.serviceType);
    await this.run(async () => {
      this.found.set(
        await this.api.caseworkGet<ProviderRow[]>(
          `cases/${this.case().id}/service-providers?${q.toString()}`,
        ),
      );
    });
  }

  protected select(p: ProviderRow): void {
    this.selected.set(p);
    if (!this.draft.serviceType && this.search.serviceType) this.draft.serviceType = this.search.serviceType;
  }

  protected async save(): Promise<void> {
    const editing = this.editing();
    const body = toBody(this.draft, {
      kind: this.kind(),
      providerId: this.selected()?.id ?? null,
      client:
        this.client() || this.programs().find((p) => p.id === this.draft.programAssignmentId)?.personId || '',
      editing: Boolean(editing),
    });
    const ok = await this.run(async () => {
      if (editing)
        await this.api.caseworkPut(
          `cases/${this.case().id}/service-logs/${editing.id}`,
          body,
          editing.version,
        );
      else await this.api.casework(`cases/${this.case().id}/service-logs`, body);
    });
    if (!ok) return;
    this.cancel();
    await this.load();
    this.changed.emit(editing ? 'Service updated.' : 'Service added.');
  }

  protected people(ids: readonly string[]): string {
    return ids.map((id) => personName(this.case().members.find((m) => m.personId === id)?.person)).join(', ');
  }

  private async load(): Promise<void> {
    await this.run(async () => {
      this.view.set(await this.api.caseworkGet<ServiceLogView>(`cases/${this.case().id}/service-logs`));
    });
    try {
      const pa = await this.api.financeGet<{
        authorizations: { serviceLogId: string | null; authorizationNumber: string | null; status: string }[];
      }>(`cases/${this.case().id}/purchase-authorizations`);
      this.authorizations.set(
        Object.fromEntries(
          pa.authorizations
            .filter((a) => a.serviceLogId)
            .map((a) => [
              a.serviceLogId!,
              a.authorizationNumber ?? (a.status === 'approved' ? 'Authorized' : 'Requested'),
            ]),
        ),
      );
    } catch {
      // Purchase authorizations are another permission; the column stays empty without it.
    }
  }

  private async run(work: () => Promise<void>): Promise<boolean> {
    this.busy.set(true);
    this.problem.set('');
    try {
      await work();
      return true;
    } catch (err) {
      const p = toProblem(err);
      this.problem.set(p.details.length ? p.details.map((x) => x.message).join(' ') : p.message);
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
