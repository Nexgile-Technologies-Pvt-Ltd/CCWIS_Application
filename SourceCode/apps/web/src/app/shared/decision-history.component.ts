import { ChangeDetectionStrategy, Component, computed, inject, input, type OnInit } from '@angular/core';
import { shortDateTime } from '@ccwis/design/angular';
import type { DecisionHistoryRow } from '../core/api/common-types';
import { CodeLabels } from './labels';

/** The code tables of what each kind of request carries (its Status and Recommendation). */
const DETAIL_TABLES: Record<string, { status: string; recommendation: string }> = {
  'intake.screening': { status: 'intake-worker-status', recommendation: 'intake-recommendation' },
  'investigation.completion': { status: 'cps-completion-status', recommendation: 'cps-recommendation' },
  'casework.closure': { status: 'closure-status', recommendation: 'closure-decision' },
};

/**
 * Increment 125 (CJAMS Decision history; intake submission history): every request sent for
 * approval on the record, newest first: what, sent by and when, sent to, the decision, who decided
 * and the note.
 */
@Component({
  selector: 'ccwis-decision-history',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card" [attr.aria-labelledby]="headingId()">
      <header>
        <h2 [id]="headingId()">{{ heading() }}</h2>
      </header>
      <div class="ds-card-body">
        @if (rows().length) {
          <div class="wrap" tabindex="0" role="region" [attr.aria-labelledby]="headingId()">
            <table class="dh">
              <caption class="sr-only">
                {{
                  heading()
                }}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Request</th>
                  @if (detailed()) {
                    <th scope="col">Status</th>
                    <th scope="col">Recommendation</th>
                  }
                  <th scope="col">Sent by</th>
                  @if (detailed()) {
                    <th scope="col">Role</th>
                  }
                  <th scope="col">Sent</th>
                  <th scope="col">Sent to</th>
                  <th scope="col">Decision</th>
                  <th scope="col">Decided by</th>
                  <th scope="col">Decided</th>
                  <th scope="col">Note</th>
                </tr>
              </thead>
              <tbody>
                @for (r of rows(); track r.id) {
                  <tr>
                    <th scope="row">{{ r.title }}</th>
                    @if (detailed()) {
                      <td>{{ detail(r, 'status') }}</td>
                      <td>{{ detail(r, 'recommendation') }}</td>
                    }
                    <td>{{ r.submittedByName ?? '—' }}</td>
                    @if (detailed()) {
                      <td>{{ r.submittedByRoles?.join(', ') || '—' }}</td>
                    }
                    <td>{{ when(r.submittedAt) }}</td>
                    <td>{{ r.assignedToName ?? 'Any supervisor' }}</td>
                    <td>{{ outcome(r.status) }}</td>
                    <td>{{ r.decidedByName ?? '—' }}</td>
                    <td>{{ r.decidedAt ? when(r.decidedAt) : '—' }}</td>
                    <td>{{ r.note || r.details?.['comments'] || '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="ds-muted">Nothing has been sent for approval yet.</p>
        }
      </div>
    </section>
  `,
  styles: `
    .wrap {
      overflow-x: auto;
    }
    .dh {
      width: 100%;
      border-collapse: collapse;
    }
    .dh th,
    .dh td {
      text-align: left;
      vertical-align: top;
      padding: 0.4rem 0.5rem;
      border-bottom: 1px solid var(--border);
    }
  `,
})
export class DecisionHistoryComponent implements OnInit {
  readonly rows = input<readonly DecisionHistoryRow[]>([]);
  readonly heading = input('Decision history');
  readonly headingId = input('dh-h');
  protected readonly when = shortDateTime;
  private readonly codes = inject(CodeLabels);
  /**
   * Video 1 f0070, f0266 (CJAMS Submission History and DECISION grid): STATUS, RECOMMENDATION and
   * ROLE, shown once any request carries what its sender chose.
   */
  protected readonly detailed = computed(() =>
    this.rows().some((r) => r.details?.['status'] || r.details?.['recommendation']),
  );

  async ngOnInit(): Promise<void> {
    // Labels only: without them the grid shows the codes.
    await this.codes
      .load(...new Set(Object.values(DETAIL_TABLES).flatMap((t) => Object.values(t))))
      .catch(() => undefined);
  }

  protected detail(r: DecisionHistoryRow, field: 'status' | 'recommendation'): string {
    const value = r.details?.[field];
    if (!value) return '—';
    const table = DETAIL_TABLES[r.kind]?.[field];
    return value
      .split(',')
      .map((v) => (table ? this.codes.label(table, v) : v))
      .join(', ');
  }

  protected outcome(status: string): string {
    return (
      {
        pending: 'Waiting',
        approved: 'Approved',
        returned: 'Returned',
        cancelled: 'Cancelled',
      }[status] ?? status
    );
  }
}
