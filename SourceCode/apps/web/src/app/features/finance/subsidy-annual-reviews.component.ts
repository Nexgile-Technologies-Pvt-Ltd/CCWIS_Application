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
import type { AgreementSignatureInput, AgreementSigner } from '../../core/api/subsidy-agreement-types';
import type { SubsidyProgram } from '../../core/api/subsidy-rate-api';
import {
  type SubsidyAnnualReview,
  SubsidyReviewApi,
  type SubsidyReviewBody,
  type SubsidyReviewsView,
} from '../../core/api/subsidy-review-api';
import { GapAgreementSignatureComponent } from '../casework/gap-agreement-signature.component';
import { answerText, missingItems, REVIEW_WORDS, type ReviewDraft, reviewStatus } from './subsidy-review-ui';

/** The form below the grid: a new review, a review being corrected, or one shown read only. */
type Open =
  | { readonly kind: 'new' }
  | { readonly kind: 'edit'; readonly review: SubsidyAnnualReview }
  | { readonly kind: 'view'; readonly review: SubsidyAnnualReview };

const SIGNERS: readonly AgreementSigner[] = ['signer1', 'signer2', 'director'];
const DATE_OF: Record<AgreementSigner, 'signer1SignedOn' | 'signer2SignedOn' | 'directorSignedOn'> = {
  signer1: 'signer1SignedOn',
  signer2: 'signer2SignedOn',
  director: 'directorSignedOn',
};

/**
 * Increment 277 (GAP3-22, GAP4-37…4-41, ADP4-38; Q7): the annual reviews of a child's guardianship
 * or adoption subsidy agreement, reusable by both programs: the Guardianship planning "Annual
 * review" step and the adoption case's Annual reviews tab (increment 284). The Reviews grid (review
 * date, approval status, action), "+ Annual review" (disabled while a review is open), the form
 * (review date, the program's ten Yes/No questions, Completed, the three sign dates and optional
 * signatures; Print, Save as draft, Submit for approval), and the case supervisor's Approved /
 * Denied with a reason. An approved review is view only (GAP4-41).
 */
@Component({
  selector: 'ccwis-subsidy-annual-reviews',
  imports: [FormsModule, AlertComponent, EmptyStateComponent, IconComponent, GapAgreementSignatureComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './subsidy-annual-reviews.component.html',
  styleUrl: './subsidy-annual-reviews.component.css',
})
export class SubsidyAnnualReviewsComponent {
  private readonly api = inject(SubsidyReviewApi);
  private readonly ccwis = inject(CcwisApi);
  readonly caseId = input.required<string>();
  readonly childPersonId = input.required<string>();
  readonly program = input.required<SubsidyProgram>();
  /** The host may lock the reviews (a step that waits for an earlier one); the server checks too. */
  readonly editable = input(true);
  /** Show the confirmation here; a host that shows `changed` itself (the planning page) turns it off. */
  readonly announce = input(true);
  /** Something was saved, sent or decided: the confirmation (the host reloads its rail). */
  readonly changed = output<string>();

  protected readonly view = signal<SubsidyReviewsView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly open = signal<Open | null>(null);
  protected m: ReviewDraft = blank('');
  private signatures: Partial<Record<AgreementSigner, AgreementSignatureInput>> = {};
  protected verdict: 'approve' | 'return' | '' = '';
  protected reason = '';
  protected readonly signers = SIGNERS;
  protected readonly dateOf = DATE_OF;
  protected readonly date = shortDate;
  protected readonly status = reviewStatus;
  protected readonly answer = answerText;
  protected readonly words = computed(() => REVIEW_WORDS[this.program()]);
  protected readonly canWork = computed(() => !!this.view()?.canWork && this.editable());
  /** The review shown in the form, if any (a new review has none). */
  protected readonly current = computed(() => {
    const o = this.open();
    return o && o.kind !== 'new' ? o.review : null;
  });
  /** The questions of the review's own form version, or the program's current form. */
  protected readonly questions = computed(
    () => this.current()?.questions ?? this.view()?.form.questions ?? [],
  );
  /** Bumped on every form change, so `missing` is recomputed. */
  private readonly touched = signal(0);
  protected readonly missing = computed(() => {
    this.touched();
    return missingItems(this.m, this.questions(), this.words().signers);
  });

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

  /** + ANNUAL REVIEW (GAP4-38): the review date defaults to the current rate period's end. */
  protected add(): void {
    this.reset(blank(this.view()?.defaults?.reviewOn ?? ''));
    this.open.set({ kind: 'new' });
  }

  protected edit(r: SubsidyAnnualReview): void {
    this.reset({
      reviewOn: r.reviewOn,
      answers: Object.fromEntries(
        r.questions.map((q) => [
          q.key,
          typeof r.answers[q.key] === 'string' ? (r.answers[q.key] as string) : null,
        ]),
      ),
      completed: r.completed,
      signer1SignedOn: r.signer1SignedOn ?? '',
      signer2SignedOn: r.signer2SignedOn ?? '',
      directorSignedOn: r.directorSignedOn ?? '',
    });
    this.open.set({ kind: 'edit', review: r });
  }

  protected show(r: SubsidyAnnualReview): void {
    this.verdict = '';
    this.reason = '';
    this.open.set({ kind: 'view', review: r });
  }

  protected close(): void {
    this.open.set(null);
  }

  protected changedField(): void {
    this.touched.update((n) => n + 1);
  }

  protected sign(signer: AgreementSigner, v: AgreementSignatureInput): void {
    this.signatures = { ...this.signatures, [signer]: v };
  }

  protected print(): void {
    window.print();
  }

  /** Save as a draft (Incomplete), or SAVE as the video does: send for supervisor approval. */
  protected save(send: boolean): Promise<void> {
    const o = this.open();
    const agreement = this.view()?.agreement;
    if (!o || o.kind === 'view' || !agreement) return Promise.resolve();
    if (send && this.missing().length) return Promise.resolve();
    const body: SubsidyReviewBody = {
      reviewOn: this.m.reviewOn,
      answers: { ...this.m.answers },
      completed: this.m.completed,
      signer1SignedOn: this.m.signer1SignedOn || null,
      signer2SignedOn: this.m.signer2SignedOn || null,
      directorSignedOn: this.m.directorSignedOn || null,
      signatures: this.signatures,
    };
    return this.run(async () => {
      const saved =
        o.kind === 'new'
          ? await this.api.create(agreement.id, body)
          : await this.api.update(o.review.id, body, o.review.version);
      if (send) await this.api.submit(saved.id, saved.version);
      this.open.set(null);
      return send ? 'Annual review submitted for supervisor approval.' : 'Annual review saved as a draft.';
    });
  }

  /** GAP4-40: Approved, or Denied with the supervisor's reason. */
  protected decide(r: SubsidyAnnualReview): Promise<void> {
    const verdict = this.verdict;
    const note = this.reason.trim();
    if (!verdict || !r.approval) return Promise.resolve();
    return this.run(async () => {
      await this.ccwis.decideApproval(r.approval!, verdict, note || undefined);
      this.open.set(null);
      return verdict === 'approve'
        ? 'Annual review approved successfully.'
        : 'Annual review denied and returned to the worker.';
    });
  }

  private reset(d: ReviewDraft): void {
    this.m = d;
    this.signatures = {};
    this.problem.set(null);
    this.changedField();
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

function blank(reviewOn: string): ReviewDraft {
  return {
    reviewOn,
    answers: {},
    completed: false,
    signer1SignedOn: '',
    signer2SignedOn: '',
    directorSignedOn: '',
  };
}
