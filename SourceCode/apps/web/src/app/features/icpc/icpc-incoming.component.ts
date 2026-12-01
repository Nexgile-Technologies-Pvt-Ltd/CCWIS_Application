import { ChangeDetectionStrategy, Component, inject, input, type OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AddressSearchComponent } from '../../shared/address-search.component';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  EmptyStateComponent,
  IconComponent,
  shortDate,
  StatusChipComponent,
} from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels, statusOf } from '../../shared/labels';

interface Incoming {
  id: string;
  requestNumber: string;
  sendingState: string;
  sendingReference: string | null;
  receivedOn: string;
  childGivenName: string;
  childFamilyName: string;
  childBirthDate: string | null;
  placementType: string;
  resourceName: string;
  resourceAddress: string | null;
  status: string;
  assignedTo: string | null;
  assignedName: string | null;
  homeStudyOn: string | null;
  recommendation: string | null;
  recommendationNote: string | null;
  decisionOn: string | null;
  decisionNote: string | null;
  supervisionReports: { on: string; note: string }[];
  closedOn: string | null;
  closeReason: string | null;
  /** Increment 62: the courtesy-supervision case opened on approval. */
  serviceCaseId: string | null;
  caseNumber: string | null;
}
interface Forms {
  workerId: string;
  completedOn: string;
  recommendation: '' | 'approve' | 'deny';
  studyNote: string;
  outcome: '' | 'approve' | 'deny';
  supervisorId: string;
  decisionOn: string;
  decisionNote: string;
  reportOn: string;
  reportNote: string;
  closeReason: string;
}

const STATUS: Record<string, string> = {
  received: 'Received',
  assigned: 'Home study in progress',
  'home-study-done': 'Home study done',
  approved: 'Placement approved; supervising',
  denied: 'Placement denied',
  closed: 'Closed',
};
const blank = (): Forms => ({
  workerId: '',
  completedOn: '',
  recommendation: '',
  studyNote: '',
  outcome: '',
  supervisorId: '',
  decisionOn: '',
  decisionNote: '',
  reportOn: '',
  reportNote: '',
  closeReason: '',
});

/**
 * Incoming ICPC requests (Minnesota RFP flow `mn-wf-icpc-incoming`; increment 50). The compact
 * administrator registers another state's request (one record per child), assigns the local
 * worker, records the decision and closes; the local worker records the home study and
 * supervision reports for the requests assigned to them.
 */
@Component({
  selector: 'ccwis-icpc-incoming',
  imports: [
    AddressSearchComponent,
    IconComponent,
    FormsModule,
    RouterLink,
    AlertComponent,
    EmptyStateComponent,
    StatusChipComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './icpc-incoming.component.html',
  styleUrls: ['../finance/finance.css', './icpc-forms.css'],
})
export class IcpcIncomingComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  /** The compact administrator (registers, assigns, decides); otherwise a local worker. */
  readonly admin = input(false);

  protected readonly items = signal<Incoming[]>([]);
  protected readonly workers = signal<{ id: string; displayName: string }[]>([]);
  /** Q50-1: approval opens a courtesy-supervision case, with the supervisor chosen here. */
  protected readonly courtesy = signal<{
    courtesyCase: boolean;
    supervisors: { id: string; name: string }[];
  }>({
    courtesyCase: false,
    supervisors: [],
  });
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  /** Increment 258: the empty state shows only once the list has loaded (a failure is not empty). */
  protected readonly loaded = signal(false);
  protected readonly date = shortDate;
  protected readonly statusOf = statusOf;
  protected readonly label = (s: string) => STATUS[s] ?? s;
  protected forms: Record<string, Forms> = {};
  protected register = {
    sendingState: '',
    sendingReference: '',
    receivedOn: '',
    placementType: '',
    resourceName: '',
    resourceAddress: '',
    children: [{ givenName: '', familyName: '', birthDate: '' }],
  };

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load('us-state', 'icpc-placement-type');
      if (this.admin()) {
        this.workers.set(await this.api.users('icpc.request.use').catch(() => []));
        this.courtesy.set(await this.api.icpcGet('incoming/supervisors'));
      }
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      this.items.set(await this.api.icpcGet<Incoming[]>('incoming'));
      this.loaded.set(true);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected formFor(id: string): Forms {
    return (this.forms[id] ??= blank());
  }

  protected addChild(): void {
    this.register.children = [...this.register.children, { givenName: '', familyName: '', birthDate: '' }];
  }

  protected registerReady(): boolean {
    const r = this.register;
    return Boolean(
      r.sendingState &&
      r.receivedOn &&
      r.placementType &&
      r.resourceName.trim() &&
      r.children.every((c) => c.givenName.trim() && c.familyName.trim()),
    );
  }

  protected doRegister = () =>
    this.run(null, async () => {
      const r = this.register;
      await this.api.icpcPost('incoming', {
        sendingState: r.sendingState,
        ...(r.sendingReference.trim() ? { sendingReference: r.sendingReference } : {}),
        receivedOn: r.receivedOn,
        placementType: r.placementType,
        resourceName: r.resourceName,
        ...(r.resourceAddress.trim() ? { resourceAddress: r.resourceAddress } : {}),
        children: r.children.map((c) => ({
          givenName: c.givenName,
          familyName: c.familyName,
          ...(c.birthDate ? { birthDate: c.birthDate } : {}),
        })),
      });
      const count = r.children.length;
      this.register = {
        sendingState: '',
        sendingReference: '',
        receivedOn: '',
        placementType: '',
        resourceName: '',
        resourceAddress: '',
        children: [{ givenName: '', familyName: '', birthDate: '' }],
      };
      return count > 1
        ? `${count} incoming requests registered, one per child.`
        : 'Incoming request registered.';
    });

  protected act = (r: Incoming, what: 'assign' | 'home-study' | 'decision' | 'supervision' | 'close') =>
    this.run(r.id, async (f) => {
      const body =
        what === 'assign'
          ? { workerId: f.workerId }
          : what === 'home-study'
            ? { completedOn: f.completedOn, recommendation: f.recommendation, note: f.studyNote }
            : what === 'decision'
              ? {
                  outcome: f.outcome,
                  decisionOn: f.decisionOn,
                  note: f.decisionNote,
                  ...(f.supervisorId ? { supervisorId: f.supervisorId } : {}),
                }
              : what === 'supervision'
                ? { on: f.reportOn, note: f.reportNote }
                : { reason: f.closeReason };
      await this.api.icpcPost(`incoming/${r.id}/${what}`, body);
      return {
        assign: 'Worker assigned; the home study timeline has started.',
        'home-study': 'Home study recorded.',
        decision: 'Decision recorded and sent back.',
        supervision: 'Supervision report recorded.',
        close: 'Incoming request closed.',
      }[what];
    });

  private async run(id: string | null, work: (f: Forms) => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.notice.set('');
    this.busy.set(true);
    try {
      this.notice.set(await work(id ? this.formFor(id) : blank()));
      if (id) delete this.forms[id];
      await this.load();
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
