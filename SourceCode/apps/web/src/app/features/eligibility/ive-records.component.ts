import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { AlertComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { IveDispositionRow, IveReport } from '../../core/api/eligibility-types';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { DocumentsPanelComponent } from '../../shared/documents-panel.component';
import { printReport } from './ive-report-print';

const REPORTS = [
  { key: 'deemed-income', label: 'Deemed Income Worksheet' },
  { key: 'income-asset', label: 'Income Asset Worksheet' },
  { key: 'initial-determination', label: 'Initial Eligibility Determination Worksheet' },
] as const;
const DECISION: Record<string, string> = {
  pending: 'Waiting for the IV-E supervisor',
  approved: 'Approved',
  returned: 'Rejected (returned to the specialist)',
  cancelled: 'Cancelled',
};

/**
 * The determination's ATTACHMENT, REPORTS and DISPOSITION (increment 188, IVE-FC-10 from FD 11
 * img44; IVE-FC-62 worksheets from img42): documents filed on the determination, the three
 * worksheets of the initial determination to print or save as PDF, and every approval request with
 * who sent it, to whom, the decision and the note.
 */
@Component({
  selector: 'ccwis-ive-records',
  imports: [DocumentsPanelComponent, AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './ive-page.component.css',
  template: `
    <section class="ds-card ds-banded block" aria-labelledby="att-h" id="ive-attachment">
      <header><h2 id="att-h">Attachment</h2></header>
      <div class="ds-card-body">
        <ccwis-documents-panel
          subjectType="eligibility.ive-determination"
          [subjectId]="determinationId()"
          [canUpload]="canUpload()"
          heading="Supporting documents"
        />
      </div>
    </section>

    <section class="ds-card ds-banded block" aria-labelledby="rep-h" id="ive-reports">
      <header><h2 id="rep-h">Reports</h2></header>
      <div class="ds-card-body">
        @if (periodNo() > 0) {
          <p class="ds-muted">The worksheets belong to the initial determination.</p>
        } @else {
          <p class="ds-muted">Each worksheet opens for printing; choose "Save as PDF" to download it.</p>
          <div class="inline">
            @for (r of reports; track r.key) {
              <button type="button" class="ds-btn" [disabled]="busy()" (click)="print(r.key)">
                {{ r.label }} (PDF)
              </button>
            }
          </div>
        }
        @if (problem(); as p) {
          <ds-alert type="error" heading="The worksheet could not be built" [reference]="p.reference">{{
            p.message
          }}</ds-alert>
        }
      </div>
    </section>

    <section class="ds-card ds-banded block" aria-labelledby="dis-h" id="ive-disposition">
      <header><h2 id="dis-h">Disposition</h2></header>
      <div class="ds-card-body scroll" tabindex="0" role="region" aria-labelledby="dis-h">
        <table class="results">
          <caption class="sr-only">
            Approval requests of the determination
          </caption>
          <thead>
            <tr>
              <th scope="col">Requested from</th>
              <th scope="col">Requested on</th>
              <th scope="col">Requested to</th>
              <th scope="col">Decision</th>
              <th scope="col">Decided by</th>
              <th scope="col">Decided on</th>
              <th scope="col">Comments</th>
            </tr>
          </thead>
          <tbody>
            @for (h of history(); track h.id) {
              <tr>
                <td>{{ h.submittedBy }}</td>
                <td>{{ date(h.submittedAt) }}</td>
                <td>{{ h.assignedTo ?? 'IV-E supervisors' }}</td>
                <td>{{ decision(h.status) }}</td>
                <td>{{ h.decidedBy ?? '—' }}</td>
                <td>{{ h.decidedAt ? date(h.decidedAt) : '—' }}</td>
                <td>{{ h.note ?? '—' }}</td>
              </tr>
            } @empty {
              <tr>
                <td colspan="7" class="ds-muted">Not sent for approval yet.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </section>
  `,
})
export class IveRecordsComponent {
  private readonly api = inject(CcwisApi);
  readonly determinationId = input.required<string>();
  readonly periodNo = input(0);
  readonly canUpload = input(false);
  /** Changes when the determination changes, so the disposition is read again. */
  readonly version = input(0);
  protected readonly reports = REPORTS;
  protected readonly history = signal<IveDispositionRow[]>([]);
  protected readonly busy = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly date = shortDate;
  protected readonly decision = (s: string) => DECISION[s] ?? s;

  constructor() {
    effect(() => {
      const id = this.determinationId();
      this.version();
      void this.api
        .iveGet<IveDispositionRow[]>(`determinations/${id}/disposition`)
        .then((rows) => this.history.set(rows))
        .catch((err: unknown) => this.problem.set(toProblem(err)));
    });
  }

  protected async print(key: string): Promise<void> {
    this.busy.set(true);
    this.problem.set(null);
    try {
      printReport(
        await this.api.iveGet<IveReport>(`determinations/${this.determinationId()}/reports/${key}`),
      );
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
