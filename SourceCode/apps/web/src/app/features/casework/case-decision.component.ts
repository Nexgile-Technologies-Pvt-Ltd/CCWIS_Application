import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  ChecklistComponent,
  ConfirmDialogComponent,
  EmptyStateComponent,
  IconComponent,
  shortDateTime,
} from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { ServiceCaseView } from '../../core/api/casework-types';
import type { DecisionHistoryRow } from '../../core/api/common-types';
import { toProblem } from '../../core/api/api';
import { CodeLabels, statusOf as statusEntry } from '../../shared/labels';

/** CJAMS APPROVAL STATUS wording on the DECISION grid (v3 45m36s, 46m12s, 46m24s). */
const APPROVAL_STATUS: Record<string, string> = {
  pending: 'Review',
  approved: 'Approved',
  returned: 'Denied',
  cancelled: 'Cancelled',
};

/**
 * Increment 156 (CJAMS DECISION tab of the service case, v3 45m00s–46m24s):
 * - the grid REQUESTED DATE, STATUS, RECOMMENDATION, USER, ROLE, REVIEWER COMMENTS, APPROVAL STATUS,
 *   APPROVED BY over the case's closure requests;
 * - ADD (the family worker, case open): the Status/Decision form — Status*, Decision*, Select
 *   Supervisor* (the case supervisor by default), Review Comments — and SAVE opens the Case Closure
 *   Checklist ("A check mark indicates…"), whose CONFIRM CLOSURE sends the request; the case stays
 *   "Open" until the supervisor decides;
 * - the supervisor it went to: "Approval status ( ) Approve ( ) Denied" and SUBMIT under the grid
 *   (Denied needs a comment: the product's rule for returning anything);
 * - RE-OPEN CASE on a closed case (the product asks for the new information).
 */
@Component({
  selector: 'ccwis-case-decision',
  imports: [IconComponent, FormsModule, ChecklistComponent, ConfirmDialogComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './case-decision.component.html',
  styleUrl: './case-decision.component.css',
})
export class CaseDecisionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly supervisors = input<readonly { id: string; displayName: string }[]>([]);
  readonly changed = output<string>();
  /** Client report 2026-11-17: a closure check was chosen (its key; the page opens its section). */
  readonly check = output<string>();
  private readonly checklist = viewChild.required(ConfirmDialogComponent);

  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly adding = signal(false);
  protected readonly when = shortDateTime;
  protected draft = { status: '', decision: '', supervisorId: '', comments: '' };
  protected verdict: 'approve' | 'deny' | '' = '';
  protected verdictNote = '';
  protected reopenReason = '';

  protected readonly rows = computed(() =>
    (this.case().decisions ?? []).filter((r) => r.kind === 'casework.closure'),
  );
  protected readonly canAdd = computed(() => {
    const c = this.case();
    return c.isFamilyWorker && c.status === 'open' && c.availableActions.includes('request-closure');
  });
  protected readonly canReopen = computed(() => this.case().availableActions.includes('reopen'));

  async ngOnInit(): Promise<void> {
    await this.codes.load('closure-status', 'closure-decision');
  }

  /** Increment 254 (look kit): the tone of a status pill (the words carry the meaning). */
  protected tone(status: string): string {
    return statusEntry(status).tone;
  }

  protected approvalStatus(r: DecisionHistoryRow): string {
    return APPROVAL_STATUS[r.status] ?? r.status;
  }

  protected statusOf(r: DecisionHistoryRow): string {
    const s = r.details?.['status'];
    return s ? this.codes.label('closure-status', s) : (r.title.split(' · ')[0] ?? '');
  }

  protected recommendationOf(r: DecisionHistoryRow): string {
    const d = r.details?.['recommendation'];
    return d ? this.codes.label('closure-decision', d) : '—';
  }

  protected add(): void {
    const id = this.case().supervisor.id;
    this.draft = {
      status: '',
      decision: '',
      supervisorId: this.supervisors().some((s) => s.id === id) ? id : '',
      comments: '',
    };
    this.problem.set('');
    this.adding.set(true);
  }

  /** SAVE: the Status/Decision form is complete, so show the Case Closure Checklist. */
  protected save(): void {
    const d = this.draft;
    // Increment 181: the case supervisor stays chosen when the list arrived after the form opened,
    // and the message names only what is missing (it named the preselected supervisor too).
    const own = this.case().supervisor.id;
    if (!d.supervisorId && this.supervisors().some((s) => s.id === own)) d.supervisorId = own;
    const missing = [
      d.status ? '' : 'Status',
      d.decision ? '' : 'Decision',
      d.supervisorId ? '' : 'Select Supervisor',
    ].filter(Boolean);
    if (missing.length) {
      const list =
        missing.length > 1 ? `${missing.slice(0, -1).join(', ')} and ${missing.at(-1)}` : missing[0];
      this.problem.set(`Please enter all required fields: ${list}.`);
      return;
    }
    this.problem.set('');
    this.checklist().open();
  }

  /** CONFIRM CLOSURE: send the request (the server checks the checklist again). */
  protected confirm(): Promise<void> {
    const d = this.draft;
    return this.run(async () => {
      await this.api.casework(`cases/${this.case().id}/transitions/request-closure`, {
        status: d.status,
        decision: d.decision,
        supervisorId: d.supervisorId,
        ...(d.comments.trim() ? { comments: d.comments.trim() } : {}),
      });
      this.adding.set(false);
    }, 'Disposition updated successfully.');
  }

  /** The supervisor's SUBMIT: Approve closes the case; Denied sends it back to the worker. */
  protected submitVerdict(): Promise<void> {
    const approval = this.case().closureApproval;
    if (!approval || !this.verdict) return Promise.resolve();
    const decision = this.verdict === 'approve' ? 'approve' : 'return';
    return this.run(
      () => this.api.decideApproval(approval, decision, this.verdictNote.trim() || undefined),
      decision === 'approve' ? 'Case closed.' : 'Closure denied. The case stays open.',
    );
  }

  protected reopen(): Promise<void> {
    return this.run(
      () =>
        this.api.casework(`cases/${this.case().id}/transitions/reopen`, { reason: this.reopenReason.trim() }),
      'Case reopened. Assign a family worker.',
    );
  }

  private async run(work: () => Promise<unknown>, message: string): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      await work();
      this.verdict = '';
      this.verdictNote = '';
      this.reopenReason = '';
      this.changed.emit(message);
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }
}
