import { ChangeDetectionStrategy, Component, inject, input, type OnInit, signal } from '@angular/core';
import { AlertComponent, DataGridComponent, type GridColumn } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import { OUTCOME_RATING_TABLE, type ResultsView } from './qa-types';

type ItemRow = ResultsView['items'][number];

/**
 * A cycle's results (increment 163): over the approved reviews, how often each item was a strength
 * or an area needing improvement, and how each outcome was rated.
 */
@Component({
  selector: 'ccwis-qa-results',
  imports: [AlertComponent, DataGridComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card ds-banded block" aria-labelledby="qres-h">
      <header><h2 id="qres-h">Results</h2></header>
      <div class="ds-card-body">
        @if (problem(); as p) {
          <ds-alert type="error" heading="The results could not be loaded" [reference]="p.reference">
            <p>{{ p.message }}</p>
          </ds-alert>
        }
        @if (results(); as r) {
          <p>
            {{ r.approvedCount }} of {{ r.reviewCount }} reviews approved; the counts are of approved reviews.
          </p>
          <div class="table-wrap" tabindex="0" role="region" aria-label="Outcome ratings">
            <table class="grid">
              <caption class="sr-only">
                Outcome ratings
              </caption>
              <thead>
                <tr>
                  <th scope="col">Outcome</th>
                  @for (o of ratingOptions(); track o.key) {
                    <th scope="col">{{ o.label }}</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (o of r.outcomes; track o.key) {
                  <tr>
                    <th scope="row">{{ o.label }}</th>
                    @for (k of ratingOptions(); track k.key) {
                      <td>{{ o.ratings[k.key] ?? 0 }}</td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <ds-data-grid
            caption="Item ratings"
            [columns]="itemColumns"
            [rows]="r.items"
            [exportable]="true"
            [initialPageSize]="25"
            emptyMessage="The instrument has no rated items."
          />
        }
      </div>
    </section>
  `,
  styleUrl: '../finance/finance.css',
})
export class QaResultsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly codes = inject(CodeLabels);
  readonly cycleId = input.required<string>();
  protected readonly results = signal<ResultsView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly ratingOptions = () => this.codes.options(OUTCOME_RATING_TABLE);
  protected readonly itemColumns: GridColumn<ItemRow>[] = [
    { key: 'item', label: 'Item', value: (i) => i.label },
    { key: 'strength', label: 'Strength', value: (i) => String(i.strength), sortValue: (i) => i.strength },
    {
      key: 'ani',
      label: 'Area needing improvement',
      value: (i) => String(i.needsImprovement),
      sortValue: (i) => i.needsImprovement,
    },
    {
      key: 'na',
      label: 'Not applicable',
      value: (i) => String(i.notApplicable),
      sortValue: (i) => i.notApplicable,
    },
  ];

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load(OUTCOME_RATING_TABLE);
      this.results.set(await this.api.reportingGet<ResultsView>(`qa/cycles/${this.cycleId()}/results`));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }
}
