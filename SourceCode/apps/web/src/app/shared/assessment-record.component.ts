import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import type { FormDefinition } from '@ccwis/engine-forms';
import { FormRendererComponent, type OptionItem, shortDate, shortDateTime } from '@ccwis/design/angular';
import { problemText, toProblem } from '../core/api/api';
import { AssessmentPdfApi } from '../core/api/assessment-pdf-api';
import { type AssessmentInstance, statusLabel } from './assessment-lifecycle';
import { printAssessment } from './assessment-print';
import { AssessmentReviewComponent } from './assessment-review.component';
import { CansSummarySheetComponent } from './cans-summary-sheet.component';

/**
 * Increment 147 (CPS) and 201 (both cases, A-5, A-10): an assessment instance opened on the case
 * page — the record (submitted date and time, who it was sent to, the supervisor's decision, comments,
 * reviewed date and signature), the answers read-only, its history, Print or download (A-5), and the
 * supervisor's review when it waits for this supervisor. Increment 223: "Download file" saves the
 * server-generated PDF; "Print or download" keeps the HTML print.
 */
@Component({
  selector: 'ccwis-assessment-record',
  imports: [FormRendererComponent, AssessmentReviewComponent, CansSummarySheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let a = item();
    <div [id]="'as-view-' + a.id" class="view">
      <h4 class="h4">{{ title() }} · {{ caseNumber() }}</h4>
      <dl class="record">
        <div>
          <dt>Assessment Submission Date Time</dt>
          <dd>{{ a.submittedAt ? dateTime(a.submittedAt) : '—' }}</dd>
        </div>
        <div>
          <dt>{{ a.status === 'completed' ? 'Completed Date Time' : 'Approval Date Time' }}</dt>
          <dd>
            {{
              (a.status === 'approved' || a.status === 'completed') && a.decidedAt
                ? dateTime(a.decidedAt)
                : '—'
            }}
          </dd>
        </div>
        @if (a.status !== 'completed') {
          <div>
            <dt>Sent to</dt>
            <dd>{{ a.routedToName ?? (a.submittedAt ? defaultSupervisor() : '—') }}</dd>
          </div>
          <div>
            <dt>Decided by</dt>
            <dd>{{ a.decidedByName ?? '—' }}</dd>
          </div>
          <div>
            <dt>Supervisor Comments</dt>
            <dd>{{ a.decisionNote || '—' }}</dd>
          </div>
          @if (reviewedDate()) {
            <div>
              <dt>Supervisor Reviewed Date</dt>
              <dd>{{ a.reviewedOn ? date(a.reviewedOn) : '—' }}</dd>
            </div>
          }
          <div>
            <dt>Supervisor Signature</dt>
            <dd>
              @if (a.supervisorSignature) {
                <img [src]="a.supervisorSignature" alt="Supervisor signature" class="sig" />
              } @else {
                Not signed
              }
            </dd>
          </div>
        }
        @if (copiedFromLabel(); as from) {
          <div>
            <dt>Copied from</dt>
            <dd>{{ from }}</dd>
          </div>
        }
      </dl>
      @if (form(); as f) {
        <ds-form-renderer
          [definition]="f"
          [options]="options()"
          [initial]="a.answers ?? null"
          [readOnly]="true"
        />
        <!-- Increment 212: the CANS Summary Sheet of an approved instance whose form defines it. -->
        @if (f.ratingSummary && a.status === 'approved' && a.answers) {
          <ccwis-cans-summary-sheet [definition]="f" [answers]="a.answers" />
        }
      } @else if (a.formKey) {
        <p class="ds-muted">Loading…</p>
      }
      <table class="ds-table history">
        <caption>
          History
        </caption>
        <thead>
          <tr>
            <th scope="col">Updated date and time</th>
            <th scope="col">Updated by</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          @for (h of a.history; track $index) {
            <tr>
              <td>{{ dateTime(h.at) }}</td>
              <td>{{ h.by }}</td>
              <td>{{ statusLabel(h.status) }}</td>
            </tr>
          } @empty {
            <tr>
              <td colspan="3" class="ds-muted">No history.</td>
            </tr>
          }
        </tbody>
      </table>
    </div>
    <div class="actions">
      <button type="button" class="ds-btn small" (click)="print()">
        Print or download<span class="sr-only"> {{ title() }}</span>
      </button>
      <button type="button" class="ds-btn small" [disabled]="downloading()" (click)="download()">
        Download file<span class="sr-only"> {{ title() }}</span>
      </button>
    </div>
    <p class="ds-muted status" role="status">{{ downloadStatus() }}</p>
    @if (downloadError(); as e) {
      <p class="ds-error" role="alert">{{ e }}</p>
    }
    @if (canReview()) {
      <ccwis-assessment-review
        [kind]="kind()"
        [caseId]="caseId()"
        [assessmentId]="a.id"
        [reviewedDate]="reviewedDate()"
        (done)="reviewed.emit($event)"
      />
    }
  `,
  styles: `
    .record {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 14rem), 1fr));
      gap: 0.5rem 1rem;
      margin: 0 0 0.75rem;
    }
    .record dt {
      font-weight: 600;
    }
    .record dd {
      margin: 0;
    }
    .sig {
      max-width: 280px;
      border: 1px solid var(--border);
      background: var(--bg);
    }
    .status:empty {
      margin: 0;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin: 0.5rem 0;
    }
  `,
})
export class AssessmentRecordComponent {
  readonly item = input.required<AssessmentInstance>();
  readonly title = input.required<string>();
  readonly caseNumber = input.required<string>();
  /** The case supervisor: where an assessment goes when the worker did not re-route it. */
  readonly defaultSupervisor = input('');
  readonly form = input<FormDefinition | null>(null);
  readonly options = input<Record<string, OptionItem[]>>({});
  readonly reviewedDate = input(false);
  readonly canReview = input(false);
  readonly kind = input<'cps' | 'service'>('cps');
  readonly caseId = input('');
  readonly copiedFromLabel = input<string | null>(null);
  readonly reviewed = output<string>();

  private readonly pdfs = inject(AssessmentPdfApi);
  protected readonly downloading = signal(false);
  protected readonly downloadStatus = signal('');
  protected readonly downloadError = signal<string | null>(null);

  protected readonly date = shortDate;
  protected readonly dateTime = shortDateTime;
  /** Video 9 (A-7): the History lists the one status vocabulary (Draft, Review, Approved, Rejected). */
  protected readonly statusLabel = statusLabel;

  private node(): HTMLElement | null {
    return document.getElementById(`as-view-${this.item().id}`);
  }
  protected print(): void {
    const el = this.node();
    if (el) printAssessment(el, `${this.title()} · ${this.caseNumber()}`);
  }
  /** Increment 223 (A-5): the server-generated PDF, saved under the name the server gives it. */
  protected async download(): Promise<void> {
    if (this.downloading()) return;
    this.downloading.set(true);
    this.downloadError.set(null);
    this.downloadStatus.set(`Preparing the PDF of ${this.title()}…`);
    try {
      const fallback = `${this.title()} ${this.caseNumber()}`.replace(/[^\w .-]+/g, '-').trim();
      const a = this.item();
      const name = await this.pdfs.download(this.kind(), this.caseId(), a.id, fallback || 'assessment');
      this.downloadStatus.set(`Downloaded ${name}.`);
    } catch (err) {
      this.downloadStatus.set('');
      this.downloadError.set(`The PDF could not be downloaded. ${problemText(toProblem(err))}`);
    } finally {
      this.downloading.set(false);
    }
  }
}
