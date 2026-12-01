import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  type ElementRef,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, EmptyStateComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CcwisApi } from '../../core/api/ccwis-api';
import {
  type SubsidyProgram,
  SubsidyRateApi,
  type SubsidyRatePeriod,
  type SubsidyRatesView,
} from '../../core/api/subsidy-rate-api';
import { SubsidyRateDialogComponent } from './subsidy-rate-dialog.component';
import { PROGRAM_WORDS, rateStatus, usd } from './subsidy-rate-ui';

/**
 * Increment 275 (GAP3-10…3-21, ADP3-35…3-42): the rate periods of a child's guardianship or adoption
 * subsidy agreement, reusable by both programs: the Guardianship planning "Subsidy rate" step and the
 * adoption subsidy page (increment 282). The agreement's start and end, the rate grid (provider ID,
 * transaction date for adoption, begin, end, monthly amount, daily rate, rate override, approval date,
 * status, actions), "+ Add" (disabled while a period is incomplete or waiting), the add / change
 * dialog, an early end, and the case supervisor's Approved / Denied decision with a reason.
 */
@Component({
  selector: 'ccwis-subsidy-rate-periods',
  imports: [FormsModule, AlertComponent, EmptyStateComponent, IconComponent, SubsidyRateDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './subsidy-rate-periods.component.html',
  styleUrl: './subsidy-rate-periods.component.css',
})
export class SubsidyRatePeriodsComponent {
  private readonly api = inject(SubsidyRateApi);
  private readonly ccwis = inject(CcwisApi);
  readonly caseId = input.required<string>();
  readonly childPersonId = input.required<string>();
  readonly program = input.required<SubsidyProgram>();
  /** The host may lock the periods (a step that waits for an earlier one); the server checks too. */
  readonly editable = input(true);
  /** Show the confirmation here; a host that shows `changed` itself (the planning page) turns it off. */
  readonly announce = input(true);
  /** Something was saved, sent or decided: the confirmation (the host reloads its rail). */
  readonly changed = output<string>();

  private readonly dialog = viewChild(SubsidyRateDialogComponent);
  private readonly endDialog = viewChild<ElementRef<HTMLDialogElement>>('endDialog');
  protected readonly view = signal<SubsidyRatesView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly ending = signal<SubsidyRatePeriod | null>(null);
  protected endOn = '';
  protected endNotes = '';
  protected verdict: Record<string, 'approve' | 'return' | ''> = {};
  protected reason: Record<string, string> = {};
  protected readonly date = shortDate;
  protected readonly usd = usd;
  protected readonly status = rateStatus;
  protected readonly words = computed(() => PROGRAM_WORDS[this.program()]);
  protected readonly adoption = computed(() => this.program() === 'adoption');
  protected readonly canWork = computed(() => !!this.view()?.canWork && this.editable());
  protected readonly pending = computed(() =>
    (this.view()?.periods ?? []).some((p) => p.status === 'incomplete' || p.status === 'review'),
  );
  protected readonly toDecide = computed(() => (this.view()?.periods ?? []).filter((p) => p.approval));

  constructor() {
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

  protected add(): void {
    this.dialog()?.open(null);
  }

  protected show(p: SubsidyRatePeriod): void {
    this.dialog()?.open(p, true);
  }

  protected edit(p: SubsidyRatePeriod): void {
    this.dialog()?.open(p);
  }

  protected print(): void {
    window.print();
  }

  protected async done(message: string): Promise<void> {
    await this.load(this.caseId(), this.childPersonId(), this.program());
    if (this.announce()) this.notice.set(message);
    this.changed.emit(message);
  }

  protected send(p: SubsidyRatePeriod): Promise<void> {
    return this.run(async () => {
      await this.api.submit(p.id, p.version);
      return 'Rate submitted for supervisor approval.';
    });
  }

  protected openEnd(p: SubsidyRatePeriod): void {
    this.ending.set(p);
    this.endOn = '';
    this.endNotes = '';
    this.endDialog()?.nativeElement.showModal();
  }

  protected closeEnd(): void {
    this.endDialog()?.nativeElement.close();
  }

  /** End early: the new end goes to the supervisor; the approved end keeps paying meanwhile. */
  protected endEarly(): Promise<void> {
    const p = this.ending();
    if (!p) return Promise.resolve();
    return this.run(async () => {
      await this.api.endEarly(p.id, { endOn: this.endOn, notes: this.endNotes.trim() || null }, p.version);
      this.closeEnd();
      return 'Early end sent for supervisor approval.';
    });
  }

  /** GAP3-15/3-16, ADP3-40: Approved, or Denied with the supervisor's reason. */
  protected decide(p: SubsidyRatePeriod): Promise<void> {
    const verdict = this.verdict[p.id];
    const note = (this.reason[p.id] ?? '').trim();
    if (!verdict || !p.approval) return Promise.resolve();
    return this.run(async () => {
      await this.ccwis.decideApproval(p.approval!, verdict, note || undefined);
      return verdict === 'approve' ? 'Agreement rate updated: approved.' : 'Agreement rate updated: denied.';
    });
  }

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.notice.set('');
    this.busy.set(true);
    try {
      await this.done(await work());
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
