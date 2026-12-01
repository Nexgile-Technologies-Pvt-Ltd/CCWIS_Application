import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AlertComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { FosterCareHistoryRow } from '../../core/api/eligibility-types';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';

/**
 * The person's Foster Care History (increment 188, IVE-FC-8; S3-FC r10–r14 "Search with Person ID →
 * Foster Care History → Removal ID → IV-E eligibility details"): each removal of the child with its
 * IV-E foster care episode, the initial determination and the review periods, each opening the
 * determination. Only determinations the user may read are listed.
 */
@Component({
  selector: 'ccwis-foster-care-history',
  imports: [RouterLink, AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './ive-page.component.css',
  template: `
    <section class="ds-card ds-banded block" aria-labelledby="fch-h">
      <header><h2 id="fch-h">Foster care history</h2></header>
      <div class="ds-card-body ds-stack">
        @if (problem(); as p) {
          <ds-alert type="error" heading="The history could not be loaded" [reference]="p.reference">{{
            p.message
          }}</ds-alert>
        }
        @for (r of rows(); track r.removalId) {
          <article>
            <h3 class="h3">
              Removal {{ r.episodeNo ?? '' }} · case {{ r.caseNumber }} · {{ date(r.removedOn) }} to
              {{ r.exitOn ? date(r.exitOn) : 'in care' }} ·
              {{ codes.label('removal-manner', r.manner) }}
            </h3>
            <div
              class="scroll"
              tabindex="0"
              role="region"
              [attr.aria-label]="'Periods of removal ' + (r.episodeNo ?? '')"
            >
              <div class="table-wrap" tabindex="0" role="region" aria-label="Foster care history">
                <table class="results">
                  <caption class="sr-only">
                    IV-E eligibility of removal
                    {{
                      r.episodeNo ?? ''
                    }}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Period</th>
                      <th scope="col">Period start date</th>
                      <th scope="col">Period end date</th>
                      <th scope="col">Status</th>
                      <th scope="col">Eligibility</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (d of r.determinations; track d.id) {
                      <tr>
                        <td>
                          <a [routerLink]="['/app/eligibility/determinations', d.id]">{{
                            d.periodNo ? 'Redetermination ' + d.periodNo : 'Initial'
                          }}</a>
                        </td>
                        <td>{{ d.periodStart ? date(d.periodStart) : '—' }}</td>
                        <td>{{ d.periodEnd ? date(d.periodEnd) : 'N/A' }}</td>
                        <td>{{ d.status }}</td>
                        <td>{{ d.outcome ? codes.label('ive-outcome', d.outcome) : 'Pending' }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>
          </article>
        } @empty {
          <p class="ds-muted">No IV-E foster care episode for this person.</p>
        }
      </div>
    </section>
  `,
})
export class FosterCareHistoryComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly personId = input.required<string>();
  protected readonly rows = signal<FosterCareHistoryRow[]>([]);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly date = shortDate;

  constructor() {
    effect(() => {
      const id = this.personId();
      void this.codes.load('ive-outcome', 'removal-manner');
      void this.api
        .iveGet<FosterCareHistoryRow[]>(`persons/${id}/foster-care-history`)
        .then((rows) => this.rows.set(rows))
        .catch((err: unknown) => this.problem.set(toProblem(err)));
    });
  }
}
