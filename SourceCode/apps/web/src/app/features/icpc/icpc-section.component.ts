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
import { AddressSearchComponent } from '../../shared/address-search.component';
import {
  AlertComponent,
  EmptyStateComponent,
  IconComponent,
  RecordHeaderComponent,
  SectionMenuComponent,
  shortDate,
  StatusChipComponent,
  type MetaItem,
  type SectionMenuItem,
} from '@ccwis/design/angular';
import type { ServiceCaseView } from '../../core/api/ccwis-api';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday } from '../../core/session/session.service';
import { CodeLabels, personName, statusOf } from '../../shared/labels';
import { ICPC_STATUS, type ChecklistBy, type IcpcRequestView } from './icpc-types';
import { ICPC_180_TABLES, IcpcRequestExtrasComponent } from './icpc-request-extras.component';

interface Details {
  receivingState: string;
  placementType: string;
  resourceName: string;
  resourceAddress: string;
}

/**
 * Interstate placement requests (ICPC; Minnesota RFP flow `mn-wf-icpc-outgoing`; increment 49): one
 * request per child (siblings together in one batch), the receiving resource, the required-documents
 * checklist that must be complete before sending, and closing or reopening.
 */
@Component({
  selector: 'ccwis-icpc-section',
  imports: [
    AddressSearchComponent,
    IconComponent,
    FormsModule,
    AlertComponent,
    EmptyStateComponent,
    RecordHeaderComponent,
    SectionMenuComponent,
    StatusChipComponent,
    IcpcRequestExtrasComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './icpc-section.component.html',
  styleUrls: ['../casework/removals-section.component.css', './icpc-section.component.css'],
})
export class IcpcSectionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly changed = output<string>();

  protected readonly requests = signal<IcpcRequestView[]>([]);
  protected readonly canRequest = signal(false);
  /** Q49-2: the agency's choice of who completes the checklist. */
  protected readonly checklistBy = signal<ChecklistBy>('worker');
  protected readonly workerTicks = computed(() => this.canWork() && this.checklistBy() !== 'administrator');
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  /** Increment 258: the empty state shows only once the requests have loaded. */
  protected readonly loaded = signal(false);
  /**
   * Increment 258 (look kit): the numbered section menu, one step per request (its header's
   * heading) and the new-request form when it is shown. A missing mark when a draft still lacks a
   * document or the placement resource; a tick when the request is closed.
   */
  protected readonly menu = computed<SectionMenuItem[]>(() => [
    ...this.requests().map((r) => ({
      id: `icpc-${r.id}`,
      label: `${r.requestNumber} · ${this.name(r.childPersonId)}`,
      icon: 'flight' as const,
      marks: {
        missing: r.status === 'draft' && !this.ready(r),
        done: r.status === 'closed',
      },
    })),
    ...(this.canWork() && this.children().length
      ? [{ id: 'icpc-new', label: 'New request', icon: 'add' as const }]
      : []),
  ]);
  protected readonly date = shortDate;
  protected readonly statusOf = statusOf;
  protected readonly label = (s: string) => ICPC_STATUS[s] ?? s;
  protected readonly canWork = computed(() => this.canRequest() && this.case().status === 'open');
  protected readonly children = computed(() => this.case().members.filter((m) => m.roles.includes('child')));
  protected draft = { children: {} as Record<string, boolean>, receivingState: '', placementType: '' };
  protected details: Record<string, Details> = {};
  protected closeReason: Record<string, string> = {};
  /** Increment 180 (Form 100B): the closure reason and when the 100B was sent. */
  protected closure: Record<string, string> = {};
  protected closureSent: Record<string, string> = {};

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load('us-state', 'icpc-placement-type', 'icpc-document', ...ICPC_180_TABLES);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      const view = await this.api.icpcGet<{
        canRequest: boolean;
        checklistBy: ChecklistBy;
        requests: IcpcRequestView[];
      }>(`cases/${this.case().id}/requests`);
      this.requests.set(view.requests);
      this.canRequest.set(view.canRequest);
      this.checklistBy.set(view.checklistBy);
      this.loaded.set(true);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected name(personId: string): string {
    return personName(this.case().members.find((m) => m.personId === personId)?.person);
  }

  /** Increment 258: the request header's fact strip. */
  protected facts(r: IcpcRequestView): MetaItem[] {
    return [
      { label: 'Receiving state', value: this.codes.label('us-state', r.receivingState) },
      { label: 'Placement type', value: this.codes.label('icpc-placement-type', r.placementType) },
      {
        label: 'Documents',
        value: `${r.documents.filter((d) => d.completedOn).length} of ${r.documents.length} complete`,
      },
    ];
  }

  protected detailsFor(r: IcpcRequestView): Details {
    return (this.details[r.id] ??= {
      receivingState: r.receivingState,
      placementType: r.placementType,
      resourceName: r.resourceName ?? '',
      resourceAddress: r.resourceAddress ?? '',
    });
  }

  protected chosen(): string[] {
    return Object.keys(this.draft.children).filter((k) => this.draft.children[k]);
  }

  protected ready(r: IcpcRequestView): boolean {
    return (
      Boolean(r.resourceName) && (this.checklistBy() !== 'worker' || r.documents.every((d) => d.completedOn))
    );
  }

  protected create = () =>
    this.run(async () => {
      const ids = this.chosen();
      await this.api.icpcPost(`cases/${this.case().id}/requests`, {
        childPersonIds: ids,
        receivingState: this.draft.receivingState,
        placementType: this.draft.placementType,
      });
      this.draft = { children: {}, receivingState: '', placementType: '' };
      return ids.length > 1 ? `${ids.length} ICPC requests drafted, one per child.` : 'ICPC request drafted.';
    });

  protected save = (r: IcpcRequestView) =>
    this.run(async () => {
      const d = this.detailsFor(r);
      await this.api.icpcPut(
        `requests/${r.id}`,
        {
          receivingState: d.receivingState,
          placementType: d.placementType,
          resourceName: d.resourceName || null,
          resourceAddress: d.resourceAddress || null,
        },
        r.version,
      );
      delete this.details[r.id];
      return 'Request details saved.';
    });

  protected toggle = (r: IcpcRequestView, key: string, done: boolean) =>
    this.run(async () => {
      await this.api.icpcPut(
        `requests/${r.id}/checklist/${key}`,
        { completedOn: done ? agencyToday() : null },
        r.version,
      );
      return done ? 'Document marked complete.' : 'Document marked not complete.';
    });

  protected step = (r: IcpcRequestView, action: 'submit' | 'close' | 'reopen') =>
    this.run(async () => {
      await this.api.icpcPost(`requests/${r.id}/transitions/${action}`, {
        ...(action === 'close' ? { reason: this.closeReason[r.id] ?? '' } : {}),
        ...(action === 'close' && this.closure[r.id] ? { closureReason: this.closure[r.id] } : {}),
        ...(action === 'close' && this.closureSent[r.id] ? { closureSentOn: this.closureSent[r.id] } : {}),
      });
      return action === 'submit'
        ? 'Request sent to the compact administrator.'
        : action === 'close'
          ? 'Request closed.'
          : 'Request reopened.';
    });

  /** Increment 180: the request extras did their work; reload the requests. */
  protected async afterExtras(message: string): Promise<void> {
    await this.load();
    this.changed.emit(message);
  }

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      const message = await work();
      await this.load();
      this.changed.emit(message);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
