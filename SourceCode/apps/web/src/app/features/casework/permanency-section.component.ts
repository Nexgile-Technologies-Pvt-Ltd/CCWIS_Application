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
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import {
  AlertComponent,
  ChecklistComponent,
  EmptyStateComponent,
  FormRendererComponent,
  IconComponent,
  shortDate,
  StatusChipComponent,
} from '@ccwis/design/angular';
import { CcwisApi, type PermanencyPlanView, type ServiceCaseView } from '../../core/api/ccwis-api';
import type { PermanencyReviewView } from '../../core/api/casework-types';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday } from '../../core/session/session.service';
import { RecordAuditLogComponent } from './record-audit-log.component';
import { CodeLabels, formCodeTables, personName, statusOf } from '../../shared/labels';
import { PROCEED_LABEL, type ProceedRequest, unplacedChildren } from './permanency-proceed';

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  submitted: 'Waiting for the supervisor',
  returned: 'Rejected: returned for changes',
  approved: 'Current plan',
  superseded: 'Replaced',
  ended: 'Ended',
};

/** `YYYY-MM-DD` for today in the agency's time zone. */
const todayInput = (): string => agencyToday();

const emptyForm = (today = todayInput()) => ({
  childPersonId: '',
  primaryGoal: '',
  concurrentGoal: '',
  goalSetOn: today,
  targetOn: '',
  justification: '',
  tprException: '',
  tprExceptionReason: '',
  // Increment 265 (GAP1-5, ADP1-5): the concurrent plan's date starts as the primary plan's.
  concurrentSetOn: today,
  primaryComments: '',
  concurrentComments: '',
  // Increment 235 (spec part B, B10).
  parent1PersonId: '',
  parent2PersonId: '',
  achievedOn: '',
  endedOn: '',
  endReason: '',
});

/** An item waiting for the signed-in supervisor ("Permanency plan review"). */
interface ReviewItem {
  readonly key: string;
  readonly kind: 'plan' | 'review';
  readonly plan: PermanencyPlanView;
  readonly review: PermanencyReviewView | null;
  readonly approval: { readonly id: string; readonly version: number };
}

/**
 * Permanency plans per child (model2.json `permanency-plan`; increment 12): goals in the order of
 * preference, supervisor approval, the 180-day review and ending the plan.
 *
 * Increment 235 (spec part B, B10; OOH-34 to OOH-36): the plans grid (PERMANENCY PLAN, CONCURRENT,
 * PLAN ESTABLISHED DATE, PLAN END DATE, STATUS, ACTION, PLAN REVIEW DUE DATE, PLAN REVIEW STATUS);
 * Add Permanency Plan with Parent 1 and Parent 2, the read-only Removal Date, Achieved Date, End Date
 * and End Reason, and the TPR status and dates (View more); the ten questions with SAVE (draft) and
 * SUBMIT; the supervisor's "Permanency plan review" with APPROVE / REJECT on the full plan; the
 * review history with the supervisor step; and the audit log.
 */
@Component({
  selector: 'ccwis-permanency-section',
  imports: [
    FormsModule,
    NgTemplateOutlet,
    AlertComponent,
    ChecklistComponent,
    FormRendererComponent,
    IconComponent,
    RecordAuditLogComponent,
    StatusChipComponent,
    EmptyStateComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './permanency-section.component.html',
  styleUrl: './removals-section.component.css',
})
export class PermanencySectionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly changed = output<string>();
  /** Increment 265: a plan row's Proceed (the page opens the planning; see permanency-proceed.ts). */
  readonly proceed = output<ProceedRequest>();
  protected readonly proceedLabel = PROCEED_LABEL;
  /** Increment 265 (GAP1-6, ADP1-7): the inline confirmation after a plan is sent for review. */
  protected readonly sent = signal('');

  protected readonly plans = signal<PermanencyPlanView[]>([]);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly editing = signal<string | null>(null);
  /** The plan open below the grid (ACTION › View). */
  protected readonly viewing = signal<string | null>(null);
  private viewChosen = false;
  /** The child the grid shows ('' = every child). */
  protected readonly child = signal('');
  /** The supervisor's open "Permanency plan review" item. */
  protected readonly reviewingItem = signal<string | null>(null);
  protected verdictNote = '';
  protected readonly date = shortDate;
  protected readonly statusOf = statusOf;
  protected readonly label = (s: string) => STATUS_LABELS[s] ?? s;

  protected form = emptyForm();
  protected review: Record<string, { reviewedOn: string }> = {};
  protected readonly reviewForm = signal<FormDefinition | null>(null);
  protected readonly questionsForm = signal<FormDefinition | null>(null);

  protected readonly canWork = computed(() => this.case().isFamilyWorker && this.case().status === 'open');
  protected readonly children = computed(() => this.case().members.filter((m) => m.roles.includes('child')));
  /** Increment 265 (GAP1-31, ADP1-3): children with no approved placement get no plan yet. */
  protected readonly unplaced = computed(() => unplacedChildren(this.case()));
  protected readonly unplacedNames = computed(() =>
    this.unplaced()
      .map((m) => personName(m.person ?? null))
      .join(', '),
  );
  /** Children whose latest plan is approved, ended or absent can start a new version (once placed). */
  protected readonly canStart = computed(() =>
    this.children().filter((m) => {
      if (this.unplaced().some((u) => u.personId === m.personId)) return false;
      const latest = this.plans().find((p) => p.childPersonId === m.personId);
      return !latest || ['approved', 'ended', 'superseded'].includes(latest.status);
    }),
  );
  protected readonly rows = computed(() =>
    this.plans().filter((p) => !this.child() || p.childPersonId === this.child()),
  );
  protected readonly current = computed(() => this.plans().find((p) => p.id === this.viewing()) ?? null);
  /** The plan being changed, when it is the current (approved) plan: only the end fields change. */
  protected readonly ending = computed(() => {
    const id = this.editing();
    return this.plans().find((p) => p.id === id && p.status === 'approved') ?? null;
  });
  /** Increment 235 (OOH-36): what waits for the signed-in supervisor on this case. */
  protected readonly toReview = computed<ReviewItem[]>(() =>
    this.plans().flatMap((plan) => [
      ...(plan.approval
        ? [{ key: `plan-${plan.id}`, kind: 'plan' as const, plan, review: null, approval: plan.approval }]
        : []),
      ...plan.reviews.flatMap((review) =>
        review.approval
          ? [{ key: `review-${review.id}`, kind: 'review' as const, plan, review, approval: review.approval }]
          : [],
      ),
    ]),
  );

  async ngOnInit(): Promise<void> {
    await Promise.all([
      this.load(),
      this.codes.load(
        'permanency-goal',
        'permanency-end-reason',
        'tpr-exception',
        'permanency-tpr-status',
        'permanency-review-status',
        'tpr-status',
      ),
    ]);
    try {
      const [review, questions] = await Promise.all([
        this.api.form('casework.permanency-review'),
        this.api.form('casework.permanency-questions'),
      ]);
      await this.codes.load(...formCodeTables(review.definition), ...formCodeTables(questions.definition));
      this.reviewForm.set(review.definition);
      this.questionsForm.set(questions.definition);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected async load(): Promise<void> {
    try {
      const plans = await this.api.permanency(this.case().id);
      this.plans.set(plans);
      // The newest plan opens below the grid at first (the worker's next step is on it).
      if (!this.viewChosen && plans[0]) this.viewing.set(plans[0].id);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected reviewFor(p: PermanencyPlanView) {
    return (this.review[p.id] ??= { reviewedOn: todayInput() });
  }

  protected options(form: FormDefinition): Record<string, { key: string; label: string }[]> {
    return Object.fromEntries(formCodeTables(form).map((t) => [t, this.codes.options(t)]));
  }

  /** Persons of the case other than the chosen child (Parent 1 and Parent 2). */
  protected parentOptions(): { personId: string; name: string }[] {
    return this.case()
      .members.filter((m) => m.personId !== this.form.childPersonId)
      .map((m) => ({
        personId: m.personId,
        name: `${m.person?.givenName ?? ''} ${m.person?.familyName ?? ''}`.trim(),
      }));
  }

  /**
   * Removal Date (read-only): the chosen child's removal, as the server last gave it with a plan, or
   * (the child's first plan, B10) the latest removal on the case view.
   */
  protected removalDateOf(childPersonId: string): string {
    const d = this.plans().find((p) => p.childPersonId === childPersonId && p.removalDate)?.removalDate;
    if (d) return this.date(d);
    const removed = this.case()
      .removals.filter((r) => r.childPersonId === childPersonId)
      .map((r) => r.removedAt)
      .sort()
      .at(-1);
    return removed ? this.date(removed) : '';
  }

  protected reviewStatus(key: string | undefined): string {
    return key ? this.codes.label('permanency-review-status', key) : '';
  }

  protected view(p: PermanencyPlanView): void {
    this.viewChosen = true;
    this.viewing.set(this.viewing() === p.id ? null : p.id);
  }

  /** A new plan version with the goal the court set (Q12-1). */
  protected startFromCourt(p: PermanencyPlanView): void {
    this.startNew();
    this.form.childPersonId = p.childPersonId;
    this.form.primaryGoal = p.courtGoal?.goal ?? '';
    this.form.parent1PersonId = p.parent1PersonId ?? '';
    this.form.parent2PersonId = p.parent2PersonId ?? '';
  }

  protected edit(p: PermanencyPlanView): void {
    this.form = {
      childPersonId: p.childPersonId,
      primaryGoal: p.primaryGoal,
      concurrentGoal: p.concurrentGoal ?? '',
      goalSetOn: p.goalSetOn,
      targetOn: p.targetOn ?? '',
      justification: p.justification ?? '',
      tprException: p.tprException ?? '',
      tprExceptionReason: p.tprExceptionReason ?? '',
      concurrentSetOn: p.concurrentSetOn ?? '',
      primaryComments: p.primaryComments ?? '',
      concurrentComments: p.concurrentComments ?? '',
      parent1PersonId: p.parent1PersonId ?? '',
      parent2PersonId: p.parent2PersonId ?? '',
      achievedOn: p.achievedOn ?? '',
      endedOn: p.status === 'approved' ? todayInput() : (p.endedOn ?? ''),
      endReason: p.endReason ?? '',
    };
    this.editing.set(p.id);
  }

  /** Add Permanency Plan: for the child chosen above the grid, when there is one. */
  protected startNew(): void {
    this.form = emptyForm();
    const chosen = this.child();
    if (chosen && this.canStart().some((m) => m.personId === chosen)) this.form.childPersonId = chosen;
    this.editing.set('new');
  }

  /** Increment 265 (GAP1-5): changing the primary plan's date carries the concurrent date along. */
  protected primaryDateChanged(value: string): void {
    if (!this.form.concurrentSetOn || this.form.concurrentSetOn === this.form.goalSetOn)
      this.form.concurrentSetOn = value;
    this.form.goalSetOn = value;
  }

  /** Increment 265: Proceed into the guardianship or adoption planning of the current plan. */
  protected proceedWith(p: PermanencyPlanView): void {
    if (p.proceed) this.proceed.emit({ target: p.proceed, childPersonId: p.childPersonId });
  }

  /** SAVE: a draft of the plan, or (the current plan) its End Date, End Reason and Achieved Date. */
  protected save = () =>
    this.run(async () => {
      const f = this.form;
      const ending = this.ending();
      if (ending) {
        await this.api.casework(`permanency/${ending.id}/transitions/end`, {
          endedOn: f.endedOn,
          endReason: f.endReason,
          ...(f.achievedOn ? { achievedOn: f.achievedOn } : {}),
        });
        this.editing.set(null);
        return 'Permanency plan ended.';
      }
      const body = {
        childPersonId: f.childPersonId,
        primaryGoal: f.primaryGoal,
        goalSetOn: f.goalSetOn,
        ...(f.concurrentGoal ? { concurrentGoal: f.concurrentGoal } : {}),
        ...(f.targetOn ? { targetOn: f.targetOn } : {}),
        ...(f.justification.trim() ? { justification: f.justification } : {}),
        ...(f.tprException ? { tprException: f.tprException, tprExceptionReason: f.tprExceptionReason } : {}),
        // Increment 178 (CJAMS Permanency Plan).
        ...(f.concurrentGoal && f.concurrentSetOn ? { concurrentSetOn: f.concurrentSetOn } : {}),
        ...(f.primaryComments.trim() ? { primaryComments: f.primaryComments } : {}),
        ...(f.concurrentComments.trim() ? { concurrentComments: f.concurrentComments } : {}),
        // Increment 235 (B10).
        ...(f.parent1PersonId ? { parent1PersonId: f.parent1PersonId } : {}),
        ...(f.parent2PersonId ? { parent2PersonId: f.parent2PersonId } : {}),
        ...(f.achievedOn ? { achievedOn: f.achievedOn } : {}),
      };
      const id = this.editing();
      // Increment 132 (F4 phase 1): send the plan's version so another user's edit is not overwritten.
      const version = this.plans().find((p) => p.id === id)?.version ?? 0;
      if (id && id !== 'new') await this.api.caseworkPut(`permanency/${id}`, body, version);
      else {
        const created = await this.api.casework<{ id: string }>(`cases/${this.case().id}/permanency`, body);
        this.viewing.set(created.id);
        this.viewChosen = true;
      }
      this.editing.set(null);
      return 'Permanency plan saved.';
    });

  /** The questions' SAVE: a draft, without the required checks. */
  protected saveQuestions = (p: PermanencyPlanView, answers: FormResponse) =>
    this.run(async () => {
      await this.api.caseworkPut(`permanency/${p.id}/questions`, { answers }, p.version);
      return 'Permanency plan saved.';
    });

  /** SUBMIT: the answers (every one required) are saved, then the plan goes to the supervisor. */
  protected submitWith = (p: PermanencyPlanView, answers: FormResponse) =>
    this.run(async () => {
      await this.api.caseworkPut(`permanency/${p.id}/questions`, { answers }, p.version);
      await this.api.casework(`permanency/${p.id}/transitions/submit`);
      this.sent.set(`The plan for ${p.childName} is with your supervisor for review.`);
      return 'Permanency plan sent to your supervisor.';
    });

  /** The review is the configured form `casework.permanency-review` (Q12-2); it goes to the supervisor. */
  protected recordReview = (p: PermanencyPlanView, answers: FormResponse) =>
    this.run(async () => {
      const r = this.reviewFor(p);
      await this.api.casework(`permanency/${p.id}/reviews`, { reviewedOn: r.reviewedOn, answers });
      delete this.review[p.id];
      return 'Permanency plan review sent to your supervisor.';
    });

  protected openReview(item: ReviewItem): void {
    this.verdictNote = '';
    this.reviewingItem.set(this.reviewingItem() === item.key ? null : item.key);
  }

  /** APPROVE, or REJECT (the approval queue's return, with the supervisor's comments). */
  protected decide = (item: ReviewItem, decision: 'approve' | 'return') =>
    this.run(async () => {
      await this.api.decideApproval(item.approval, decision, this.verdictNote.trim() || undefined);
      this.reviewingItem.set(null);
      this.verdictNote = '';
      const what = item.kind === 'plan' ? 'Permanency plan' : 'Permanency plan review';
      return decision === 'approve' ? `${what} approved.` : `${what} rejected and returned to the worker.`;
    });

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.sent.set('');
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
