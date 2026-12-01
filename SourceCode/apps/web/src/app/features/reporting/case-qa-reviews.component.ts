import { ChangeDetectionStrategy, Component, inject, input, type OnInit, signal } from '@angular/core';
import { shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { CodeLabels } from '../../shared/labels';
import { OUTCOME_RATING_TABLE } from './qa-types';

interface CaseReview {
  id: string;
  cycleName: string;
  reviewerName: string | null;
  approvedAt: string | null;
  outcome: string | null;
  outcomes: { key: string; label: string; rating: string | null }[];
  items: { key: string; label: string; rating: string | null; rationale: string | null }[];
  findings: Record<string, string | null>;
}

/**
 * The case's finished QA reviews (increment 163), on the case's History tab for its worker and
 * supervisor, when the agency shares them (default: once approved). Nothing shows when there are none
 * or the agency does not share them.
 */
@Component({
  selector: 'ccwis-case-qa-reviews',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (reviews().length) {
      <section class="ds-card" aria-labelledby="cqa-h">
        <header><h2 id="cqa-h">QA reviews</h2></header>
        <div class="ds-card-body">
          @for (r of reviews(); track r.id) {
            <article [attr.aria-labelledby]="'cqa-' + r.id">
              <h3 class="h3" [id]="'cqa-' + r.id">{{ r.cycleName }}</h3>
              <p class="ds-muted">
                {{ codes.label('qa-outcome', r.outcome) }}
                @if (r.approvedAt) {
                  · approved {{ date(r.approvedAt) }}
                }
                @if (r.reviewerName) {
                  · reviewer {{ r.reviewerName }}
                }
              </p>
              <ul>
                @for (o of r.outcomes; track o.key) {
                  <li>{{ o.label }}: {{ codes.label(ratingTable, o.rating) }}</li>
                }
              </ul>
              @for (i of needsImprovement(r); track i.key) {
                <p>
                  <strong>{{ i.label }}</strong> needs improvement{{ i.rationale ? ': ' + i.rationale : '.' }}
                </p>
              }
              @if (r.findings['findings']) {
                <p><strong>Findings:</strong> {{ r.findings['findings'] }}</p>
              }
              @if (r.findings['correctiveAction']) {
                <p>
                  <strong>Corrective action:</strong> {{ r.findings['correctiveAction'] }}
                  @if (r.findings['correctiveActionDue']) {
                    (due {{ date(r.findings['correctiveActionDue']) }})
                  }
                </p>
              }
            </article>
          }
        </div>
      </section>
    }
  `,
})
export class CaseQaReviewsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly caseId = input.required<string>();
  protected readonly reviews = signal<CaseReview[]>([]);
  protected readonly date = shortDate;
  protected readonly ratingTable = OUTCOME_RATING_TABLE;
  protected readonly needsImprovement = (r: CaseReview) =>
    r.items.filter((i) => i.rating === 'needs-improvement');

  async ngOnInit(): Promise<void> {
    try {
      const view = await this.api.reportingGet<{ shared: boolean; reviews: CaseReview[] }>(
        `qa/cases/${this.caseId()}/reviews`,
      );
      if (view.reviews.length) await this.codes.load('qa-outcome', OUTCOME_RATING_TABLE);
      this.reviews.set(view.reviews);
    } catch {
      // A user who cannot read the reviews sees nothing here; the rest of the tab is unaffected.
      this.reviews.set([]);
    }
  }
}
