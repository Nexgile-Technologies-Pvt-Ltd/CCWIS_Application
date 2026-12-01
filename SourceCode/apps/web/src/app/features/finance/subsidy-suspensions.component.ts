import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, EmptyStateComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { SubsidyProgram } from '../../core/api/subsidy-rate-api';
import {
  SubsidySuspensionApi,
  type SubsidySuspension,
  type SubsidySuspensionsView,
} from '../../core/api/subsidy-suspension-api';
import { CodeLabels } from '../../shared/labels';
import {
  blankSuspension,
  canSubmitSuspension,
  SUSPENSION_WORDS,
  suspensionBody,
  suspensionForm,
  type SuspensionForm,
  suspensionStatus,
} from './subsidy-suspension-ui';

const REASONS = 'subsidy-suspension-reason';

/**
 * Increment 278 (GAP4-7…4-12, GAP4-25, GAP4-33…4-36, GAP4-43): the suspensions of payments of a
 * child's guardianship or adoption subsidy agreement, reusable by both programs: the Guardianship
 * planning "Suspension" step and the adoption case's "Suspension of payments" tab (increment 284).
 * The grid (reason, start, end, notes, status, Edit while the suspension may change), the
 * "Suspension details" form (reason, start, end, notes; PRINT, CANCEL, SUBMIT FOR APPROVAL once
 * something changed) for the system suspension's change or a new one, and the case supervisor's
 * Approved / Denied with a reason. Only approved dates stop payments (Q11).
 */
@Component({
  selector: 'ccwis-subsidy-suspensions',
  imports: [FormsModule, AlertComponent, EmptyStateComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './subsidy-suspensions.component.html',
  styleUrl: './subsidy-suspensions.component.css',
})
export class SubsidySuspensionsComponent {
  private readonly api = inject(SubsidySuspensionApi);
  private readonly ccwis = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly caseId = input.required<string>();
  readonly childPersonId = input.required<string>();
  readonly program = input.required<SubsidyProgram>();
  /** The host may lock the suspensions (a step that waits for an earlier one); the server checks too. */
  readonly editable = input(true);
  /** Show the confirmation here; a host that shows `changed` itself (the planning page) turns it off. */
  readonly announce = input(true);
  /** Something was sent or decided: the confirmation (the host reloads its rail). */
  readonly changed = output<string>();

  protected readonly view = signal<SubsidySuspensionsView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  /** The suspension being changed (EDIT), or null for a new one. */
  protected readonly editing = signal<SubsidySuspension | null>(null);
  protected form: SuspensionForm = blankSuspension();
  private start: SuspensionForm = blankSuspension();
  protected verdict: Record<string, 'approve' | 'return' | ''> = {};
  protected reason: Record<string, string> = {};
  protected readonly date = shortDate;
  protected readonly status = suspensionStatus;
  protected readonly words = computed(() => SUSPENSION_WORDS[this.program()]);
  protected readonly canWork = computed(() => !!this.view()?.canWork && this.editable());
  protected readonly toDecide = computed(() => (this.view()?.suspensions ?? []).filter((s) => s.approval));
  /** The system reason only for the system suspension; the worker picks the others. */
  protected readonly reasons = computed(() => {
    const system = this.view()?.systemReason;
    const e = this.editing();
    return this.codes
      .options(REASONS)
      .filter((o) => (e?.source === 'system' ? o.key === e.reason : o.key !== system));
  });

  constructor() {
    void this.codes.load(REASONS);
    effect(() => {
      const key = [this.caseId(), this.childPersonId(), this.program()] as const;
      untracked(() => void this.load(...key));
    });
  }

  private async load(caseId: string, child: string, program: SubsidyProgram): Promise<void> {
    try {
      this.view.set(await this.api.forCase(caseId, child, program));
      this.problem.set(null);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected reasonLabel(key: string): string {
    return this.codes.label(REASONS, key);
  }

  protected ready(): boolean {
    return canSubmitSuspension(this.form, this.start);
  }

  /** EDIT (GAP4-8, GAP4-33): the form below the grid, prefilled. */
  protected edit(s: SubsidySuspension): void {
    this.editing.set(s);
    this.form = suspensionForm(s);
    this.start = suspensionForm(s);
    this.problem.set(null);
    setTimeout(() => document.getElementById('ss-from')?.focus());
  }

  protected cancel(): void {
    this.editing.set(null);
    this.form = blankSuspension();
    this.start = blankSuspension();
    this.problem.set(null);
  }

  protected print(): void {
    window.print();
  }

  /** SUBMIT FOR APPROVAL (GAP4-9): "Suspension details submitted for supervisor approval." */
  protected submit(): Promise<void> {
    const v = this.view();
    if (!v?.agreement || !this.ready()) return Promise.resolve();
    const body = suspensionBody(this.form);
    const e = this.editing();
    return this.run(async () => {
      if (e) await this.api.change(e.id, body, e.version);
      else await this.api.create(v.agreement!.id, body);
      this.cancel();
      return 'Suspension details submitted for supervisor approval.';
    });
  }

  /** GAP4-12, GAP4-35: Approved, or Denied with the supervisor's reason. */
  protected decide(s: SubsidySuspension): Promise<void> {
    const verdict = this.verdict[s.id];
    const note = (this.reason[s.id] ?? '').trim();
    if (!verdict || !s.approval) return Promise.resolve();
    return this.run(async () => {
      await this.ccwis.decideApproval(s.approval!, verdict, note || undefined);
      return verdict === 'approve' ? 'Suspension approved.' : 'Suspension denied.';
    });
  }

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.notice.set('');
    this.busy.set(true);
    try {
      const message = await work();
      await this.load(this.caseId(), this.childPersonId(), this.program());
      if (this.announce()) this.notice.set(message);
      this.changed.emit(message);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
