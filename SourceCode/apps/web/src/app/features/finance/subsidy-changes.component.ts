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
import { RouterLink } from '@angular/router';
import { AlertComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CcwisApi } from '../../core/api/ccwis-api';
import {
  type SubsidyChange,
  SubsidyChangeApi,
  type SubsidyChangesView,
} from '../../core/api/subsidy-change-api';
import type { SubsidyProgram } from '../../core/api/subsidy-rate-api';
import { CodeLabels } from '../../shared/labels';
import {
  blankExtension,
  blankSwitch,
  CHANGE_WORDS,
  canSubmitExtension,
  canSubmitSwitch,
  changeKind,
  changeStatus,
  type ExtensionForm,
  type SwitchForm,
} from './subsidy-change-ui';

const REASONS = 'subsidy-switch-reason';

/**
 * Increment 279 (GAP1-43; the client documents' switch rule): the "Agreement changes" of a child's
 * approved guardianship or adoption subsidy agreement, reusable by both programs (the guardianship
 * planning Agreement step; the adoption case, increment 284). Who is paid (primary and secondary
 * with their provider IDs), the end in force and the latest extension end, the requests grid, the
 * case supervisor's Approved / Denied with a reason, and the two forms: switch the guardian or
 * adoptive parent (only when both have their own provider ID) and extension past 18 (to the day
 * before the 21st birthday at the latest). After an approved switch, a notice tells the worker to add
 * the new primary's rate period.
 */
@Component({
  selector: 'ccwis-subsidy-agreement-changes',
  imports: [FormsModule, RouterLink, AlertComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './subsidy-changes.component.html',
  styleUrl: './subsidy-changes.component.css',
})
export class SubsidyAgreementChangesComponent {
  private readonly api = inject(SubsidyChangeApi);
  private readonly ccwis = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly caseId = input.required<string>();
  readonly childPersonId = input.required<string>();
  readonly program = input.required<SubsidyProgram>();
  /** The host may lock the changes; the server checks too. */
  readonly editable = input(true);
  /** Show the confirmation here; a host that shows `changed` itself turns it off. */
  readonly announce = input(true);
  /** Where the worker adds the new primary's rate period (the subsidy rate step or tab). */
  readonly rateLink = input<readonly string[] | null>(null);
  /** Something was sent or decided: the confirmation (the host reloads its rail). */
  readonly changed = output<string>();

  protected readonly view = signal<SubsidyChangesView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  /** The open form: switch, extension, or none. */
  protected readonly mode = signal<'switch' | 'extension' | null>(null);
  protected switchForm: SwitchForm = blankSwitch();
  protected extensionForm: ExtensionForm = blankExtension();
  protected verdict: Record<string, 'approve' | 'return' | ''> = {};
  protected reason: Record<string, string> = {};
  protected readonly date = shortDate;
  protected readonly status = changeStatus;
  protected readonly words = computed(() => CHANGE_WORDS[this.program()]);
  protected readonly canWork = computed(
    () => !!this.view()?.canWork && this.editable() && !this.view()?.blockedReason,
  );
  protected readonly toDecide = computed(() => (this.view()?.changes ?? []).filter((c) => c.approval));
  protected readonly reasons = computed(() => this.codes.options(REASONS));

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

  protected kind(c: SubsidyChange): string {
    return changeKind(c, this.program());
  }

  protected reasonLabel(c: SubsidyChange): string {
    if (!c.reason) return '';
    return c.kind === 'switch-payee' ? this.codes.label(REASONS, c.reason) : c.reason;
  }

  protected open(mode: 'switch' | 'extension'): void {
    this.mode.set(this.mode() === mode ? null : mode);
    this.problem.set(null);
    setTimeout(() => document.getElementById(mode === 'switch' ? 'sc-effective' : 'sc-extend')?.focus());
  }

  protected cancel(): void {
    this.mode.set(null);
    this.switchForm = blankSwitch();
    this.extensionForm = blankExtension();
    this.problem.set(null);
  }

  protected switchReady(): boolean {
    return canSubmitSwitch(this.switchForm);
  }

  protected extensionReady(): boolean {
    const a = this.view()?.agreement;
    return canSubmitExtension(this.extensionForm, a?.endOn ?? null, a?.latestExtensionEnd ?? null);
  }

  protected submitSwitch(): Promise<void> {
    const a = this.view()?.agreement;
    if (!a || !this.switchReady()) return Promise.resolve();
    const f = this.switchForm;
    return this.run(async () => {
      await this.api.requestSwitch(a.id, {
        effectiveOn: f.effectiveOn,
        reason: f.reason,
        notes: f.notes.trim() || null,
        toProviderRefId: a.secondary?.id ?? null,
      });
      this.cancel();
      return `The ${this.words().person} switch was sent for supervisor approval.`;
    });
  }

  protected submitExtension(): Promise<void> {
    const a = this.view()?.agreement;
    if (!a || !this.extensionReady()) return Promise.resolve();
    const f = this.extensionForm;
    return this.run(async () => {
      await this.api.requestExtension(a.id, {
        extendTo: f.extendTo,
        reason: f.reason.trim() || null,
        notes: f.notes.trim() || null,
      });
      this.cancel();
      return 'The extension was sent for supervisor approval.';
    });
  }

  /** Approved, or Denied with the supervisor's reason. */
  protected decide(c: SubsidyChange): Promise<void> {
    const verdict = this.verdict[c.id];
    const note = (this.reason[c.id] ?? '').trim();
    if (!verdict || !c.approval) return Promise.resolve();
    return this.run(async () => {
      await this.ccwis.decideApproval(c.approval!, verdict, note || undefined);
      if (verdict !== 'approve') return 'Change denied.';
      return c.kind === 'extension'
        ? 'Extension approved: the agreement end date moved.'
        : 'Switch approved: the rate period ended on the effective date. The worker adds a new rate period for the new primary.';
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
