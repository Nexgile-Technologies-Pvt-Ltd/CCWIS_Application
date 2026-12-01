import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  DashboardGridComponent,
  DonutCardComponent,
  EmptyStateComponent,
  IconComponent,
  KpiRowComponent,
  PageHeaderComponent,
  PriorityAlertsComponent,
  RecentActivityComponent,
  shortDate,
  StatusChipComponent,
  type StatusTile,
  StatusTilesComponent,
  statusTiles,
  tileRows,
} from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday, SessionService } from '../../core/session/session.service';
import { CodeLabels, statusOf } from '../../shared/labels';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import { icpcAlerts, icpcByStatus, icpcKpis, icpcRecent } from './icpc-glance';
import { IcpcIncomingComponent } from './icpc-incoming.component';
import { ICPC_STATUS, type IcpcRequestView } from './icpc-types';

interface Forms {
  outcome: 'approved' | 'denied' | '';
  decisionOn: string;
  decisionNote: string;
  resendNote: string;
  direction: 'sent' | 'received' | '';
  note: string;
}

/**
 * ICPC requests for the state compact administrator (Minnesota RFP flow `mn-wf-icpc-outgoing`;
 * increment 49): requests waiting for review (decided in the approvals queue), and for those sent,
 * the receiving state's decision, communications with it and a resend that keeps the history.
 */
@Component({
  selector: 'ccwis-icpc-page',
  imports: [
    FormsModule,
    RouterLink,
    AlertComponent,
    PageHeaderComponent,
    StatusChipComponent,
    IcpcIncomingComponent,
    DashboardGridComponent,
    DonutCardComponent,
    EmptyStateComponent,
    IconComponent,
    KpiRowComponent,
    PriorityAlertsComponent,
    RecentActivityComponent,
    StatusTilesComponent,
    UsefulLinksComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './icpc-page.component.html',
  styleUrls: ['../finance/finance.css', './icpc-forms.css', './icpc-page.component.css'],
})
export class IcpcPageComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly isAdmin = computed(() => this.session.can('icpc.request.approve', 'use'));
  protected readonly codes = inject(CodeLabels);
  protected readonly requests = signal<IcpcRequestView[]>([]);
  /** Increment 83: KPI tiles by status; choosing one narrows the list below. */
  protected readonly tiles = statusTiles<IcpcRequestView>(ICPC_STATUS, {
    approved: 'success',
    denied: 'error',
    'under-review': 'warning',
    closed: 'neutral',
  });
  protected readonly chosen = signal<string | null>(null);
  /** Increment 258 (look kit): the status tiles with their counts, over the loaded requests. */
  protected readonly statusTiles = computed<StatusTile[]>(() =>
    this.tiles.map((t) => ({
      key: t.key,
      label: t.label,
      count: this.requests().filter(t.match).length,
      hint: t.context,
      tone: t.tone === 'error' ? 'danger' : (t.tone ?? 'info'),
    })),
  );
  /** Increment 258: figures and rail only once the requests have loaded (a failure is not zero). */
  protected readonly loaded = signal(false);
  protected readonly kpis = computed(() => icpcKpis(this.requests()));
  protected readonly byStatus = computed(() => icpcByStatus(this.requests()));
  protected readonly alerts = computed(() => icpcAlerts(this.requests()));
  protected readonly recent = computed(() =>
    icpcRecent(this.requests(), shortDate, (k) => this.codes.label('us-state', k)),
  );
  protected readonly shownRequests = computed(() => tileRows(this.requests(), this.tiles, this.chosen()));
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly statusOf = statusOf;
  protected readonly label = (s: string) => ICPC_STATUS[s] ?? s;
  protected readonly waiting = computed(
    () => this.requests().filter((r) => r.status === 'under-review').length,
  );
  protected readonly completed = (r: IcpcRequestView) => r.documents.filter((d) => d.completedOn).length;
  /** Q49-2: the administrator completes the checklist when the agency says so. */
  protected readonly adminTicks = (r: IcpcRequestView) =>
    r.checklistBy !== undefined && r.checklistBy !== 'worker' && ['draft', 'under-review'].includes(r.status);
  protected forms: Record<string, Forms> = {};

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load('us-state', 'icpc-placement-type', 'icpc-document');
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load();
  }

  private async load(): Promise<void> {
    if (!this.isAdmin()) return;
    try {
      this.requests.set(await this.api.icpcGet<IcpcRequestView[]>('requests'));
      this.loaded.set(true);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  /** Increment 258: the header's primary action moves to the register form (its first field). */
  protected toRegister(): void {
    const field = document.getElementById('reg-st');
    field?.scrollIntoView({ block: 'center' });
    field?.focus();
  }

  protected formFor(id: string): Forms {
    return (this.forms[id] ??= {
      outcome: '',
      decisionOn: '',
      decisionNote: '',
      resendNote: '',
      direction: '',
      note: '',
    });
  }

  protected decide = (r: IcpcRequestView) =>
    this.run(r, async (f) => {
      await this.api.icpcPost(`requests/${r.id}/decision`, {
        outcome: f.outcome,
        decisionOn: f.decisionOn,
        note: f.decisionNote,
      });
      return "Receiving state's decision recorded.";
    });

  protected toggle = (r: IcpcRequestView, key: string, done: boolean) =>
    this.run(r, async () => {
      await this.api.icpcPut(
        `requests/${r.id}/checklist/${key}`,
        { completedOn: done ? agencyToday() : null },
        r.version,
      );
      return done ? 'Document marked complete.' : 'Document marked not complete.';
    });

  protected resend = (r: IcpcRequestView) =>
    this.run(r, async (f) => {
      await this.api.icpcPost(`requests/${r.id}/resend`, { note: f.resendNote });
      return 'Request sent again.';
    });

  protected communicate = (r: IcpcRequestView) =>
    this.run(r, async (f) => {
      await this.api.icpcPost(`requests/${r.id}/communications`, { direction: f.direction, note: f.note });
      return 'Communication logged.';
    });

  private async run(r: IcpcRequestView, work: (f: Forms) => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.notice.set('');
    this.busy.set(true);
    try {
      this.notice.set(await work(this.formFor(r.id)));
      delete this.forms[r.id];
      await this.load();
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
