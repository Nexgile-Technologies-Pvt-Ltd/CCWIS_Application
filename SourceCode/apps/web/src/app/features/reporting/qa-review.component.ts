import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { FormResponse } from '@ccwis/engine-forms';
import {
  AlertComponent,
  BreadcrumbComponent,
  FormRendererComponent,
  IconComponent,
  RecordHeaderComponent,
  RecordLayoutComponent,
  SectionMenuComponent,
  type SectionMenuItem,
  shortDate,
  StatusChipComponent,
} from '@ccwis/design/angular';
import { UiSettings } from '../../core/ui-settings.service';
import { jumpTo } from '../../shared/section-jump';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import { GlanceRailComponent } from '../../shared/glance-rail.component';
import { reviewAlerts, reviewFigures, reviewPeople } from './qa-glance';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiErrorDetail, type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { CodeLabels, formCodeTables } from '../../shared/labels';
import { OUTCOME_RATING_TABLE, type ReviewView, reviewStatus } from './qa-types';

/**
 * One sampled case's QA review (increment 163): the reviewer completes the cycle's instrument
 * against the case — items that do not apply are shown as such, an area needing improvement asks
 * why — saves drafts and submits it with an overall outcome; the outcome ratings follow from the
 * items. A QA supervisor other than the reviewer approves it or returns it with a note.
 */
@Component({
  selector: 'ccwis-qa-review',
  imports: [
    FormsModule,
    RouterLink,
    AlertComponent,
    BreadcrumbComponent,
    IconComponent,
    SectionMenuComponent,
    UsefulLinksComponent,
    FormRendererComponent,
    RecordHeaderComponent,
    StatusChipComponent,
    RecordLayoutComponent,
    GlanceRailComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './qa-review.component.html',
  styleUrl: '../finance/finance.css',
})
export class QaReviewComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  readonly id = input.required<string>();

  protected readonly review = signal<ReviewView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly errors = signal<readonly ApiErrorDetail[]>([]);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  /** Increment 196: the right rail, from the view already loaded. */
  protected readonly glance = { figures: reviewFigures, alerts: reviewAlerts, people: reviewPeople };
  protected readonly status = reviewStatus;
  protected readonly ui = inject(UiSettings);
  protected readonly jump = jumpTo;
  /** Increment 260: the numbered section menu: the sections the review shows now. */
  protected readonly sections = computed<SectionMenuItem[]>(() => {
    const r = this.review();
    return [
      ...(r?.outcomeRatings ? [{ id: 'qrv-o', label: 'Outcome ratings', icon: 'insights' } as const] : []),
      ...(r?.canDecide ? [{ id: 'qrv-d', label: 'Decision', icon: 'verified_user' } as const] : []),
      { id: 'qrv-i', label: 'Instrument', icon: 'list' },
    ];
  });
  protected print(): void {
    window.print();
  }
  protected readonly canReadCases = computed(() => this.session.can('casework.case.qa-read', 'use'));
  protected readonly options = computed(() => {
    const r = this.review();
    return r
      ? Object.fromEntries(formCodeTables(r.instrument.form).map((t) => [t, this.codes.options(t)]))
      : {};
  });
  protected readonly period = computed(() => {
    const r = this.review();
    if (!r?.periodFrom && !r?.periodTo) return 'Any time';
    return `${r.periodFrom ? shortDate(r.periodFrom) : '…'} to ${r.periodTo ? shortDate(r.periodTo) : '…'}`;
  });
  protected outcome = '';
  protected note = '';

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      const r = await this.api.reportingGet<ReviewView>(`qa/reviews/${this.id()}`);
      await this.codes.load('qa-outcome', OUTCOME_RATING_TABLE, ...formCodeTables(r.instrument.form));
      // A draft saves the answers only: keep the outcome the reviewer already chose until submit.
      this.outcome = r.outcome ?? this.outcome;
      this.review.set(r);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected rating = (key: string) => {
    const r = this.review()?.outcomeRatings?.[key];
    return r ? this.codes.label(OUTCOME_RATING_TABLE, r.rating) : '';
  };

  protected saveDraft = (answers: FormResponse) =>
    this.run(async (r) => {
      await this.api.reportingPut(`qa/reviews/${r.id}`, { answers }, r.version);
      return 'Draft saved.';
    });

  protected submit = (answers: FormResponse) =>
    this.run(async (r) => {
      await this.api.reportingPost(
        `qa/reviews/${r.id}/submit`,
        { answers, outcome: this.outcome },
        r.version,
      );
      return 'Review sent to the QA supervisor.';
    });

  protected decide = (decision: 'approve' | 'return') =>
    this.run(async (r) => {
      const note = this.note.trim();
      await this.api.reportingPost(
        `qa/reviews/${r.id}/decision`,
        { decision, ...(note ? { note } : {}) },
        r.version,
      );
      this.note = '';
      return decision === 'approve' ? 'Review approved.' : 'Review returned to the reviewer.';
    });

  private async run(work: (r: ReviewView) => Promise<string>): Promise<void> {
    const r = this.review();
    if (!r) return;
    this.problem.set(null);
    this.errors.set([]);
    this.notice.set('');
    this.busy.set(true);
    try {
      const message = await work(r);
      await this.load();
      this.notice.set(message);
    } catch (err) {
      const p = toProblem(err);
      this.problem.set(p);
      this.errors.set(p.details);
    } finally {
      this.busy.set(false);
    }
  }
}
