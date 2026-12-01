import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { ReportView } from '../../core/api/ccwis-api';
import { CodeLabels } from '../../shared/labels';

/**
 * Increment 148 (CJAMS intake Decision tab, video 1 at 20m06s and video 3 at 11m24s): the worker's
 * "Status *" and the grid with one row per request sub-type — INTAKE NUMBER, COMPLAINT TYPE (blank
 * in both videos), SUB TYPES ("IR" for CPS, the request types for RFS), INTAKE RECOMMENDATION (the
 * worker chooses: "Screen In" / "Screen Out") and SUPERVISOR DECISION (greyed for the worker; the
 * report's decision once the supervisor has made it).
 *
 * Increment 173 (CJAMS ROA CPS and I&R suites): the lists come from the purpose
 * (intake.purpose-fields); a fixed Status or recommendation is set and greyed (ROA "Request to close
 * ROA CPS" and "Progress ROA"; I&R "Recommended to Close I&R"); the COMPLAINT TYPE cell shows the
 * purpose's complaint type ("ROA-CPS").
 */
@Component({
  selector: 'ccwis-decision-grid',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let r = report();
    @if (editable()) {
      <div class="ds-field status">
        <label for="worker-status">Status <span class="ds-req">(required)</span></label>
        <select
          id="worker-status"
          name="workerStatus"
          [ngModel]="status()"
          (ngModelChange)="status.set($event)"
          [disabled]="statusFixed()"
        >
          <option value="">Select</option>
          @for (o of codes.options(statusTable()); track o.key) {
            <option [value]="o.key">{{ o.label }}</option>
          }
        </select>
      </div>
    } @else if (r.workerStatus) {
      <p>
        Status: <strong>{{ codes.label(statusTable(), r.workerStatus) }}</strong>
      </p>
    }
    <!-- Increment 190 (ROH-18): the supervisor's Status recorded with the approval ("Accepted"). -->
    @if (!editable() && r.supervisorStatus) {
      <p>
        Supervisor status:
        <strong>{{
          codes.label(
            r.purposeFields?.supervisorStatusTable || 'intake-supervisor-status',
            r.supervisorStatus
          )
        }}</strong>
      </p>
    }
    <div class="table-wrap" tabindex="0" role="region" aria-label="Intake decision grid">
      <table class="ds-table">
        <caption class="sr-only">
          Intake decision by sub-type
        </caption>
        <thead>
          <tr>
            <th scope="col">Intake number</th>
            <th scope="col">Complaint type</th>
            <th scope="col">Sub types</th>
            <th scope="col">Intake recommendation</th>
            <th scope="col">Supervisor decision</th>
          </tr>
        </thead>
        <tbody>
          @for (row of r.decisionRows ?? []; track row.subType; let i = $index) {
            <tr>
              <td>{{ r.reportNumber }}</td>
              <td>{{ complaintType() }}</td>
              <td>{{ codes.label(row.codeTable, row.subType) }}</td>
              <td>
                @if (editable()) {
                  <select
                    [id]="'rec-' + i"
                    [name]="'rec-' + i"
                    [attr.aria-label]="'Intake recommendation, ' + codes.label(row.codeTable, row.subType)"
                    [ngModel]="recommendations()[row.subType] ?? ''"
                    (ngModelChange)="choose(row.subType, $event)"
                    [disabled]="recommendationFixed()"
                  >
                    <option value="">Select</option>
                    @for (o of codes.options(recommendationTable()); track o.key) {
                      <option [value]="o.key">{{ o.label }}</option>
                    }
                  </select>
                } @else {
                  {{ row.recommendation ? codes.label(recommendationTable(), row.recommendation) : '—' }}
                }
              </td>
              <td>
                @if (editable()) {
                  <select
                    [attr.aria-label]="'Supervisor decision, ' + codes.label(row.codeTable, row.subType)"
                    disabled
                  >
                    <option value=""></option>
                  </select>
                } @else {
                  {{ supervisorDecision() }}
                }
              </td>
            </tr>
          } @empty {
            <tr>
              <td colspan="5" class="ds-muted">
                The sub-types appear once the screening or the request details are recorded.
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
  styles: `
    .status {
      max-width: 22rem;
    }
    .table-wrap {
      overflow-x: auto;
      margin: 0.5rem 0 1rem;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    th,
    td {
      text-align: left;
      padding: 0.45rem 0.6rem;
      border-bottom: 1px solid var(--border);
      vertical-align: middle;
    }
  `,
})
export class DecisionGridComponent {
  protected readonly codes = inject(CodeLabels);
  readonly report = input.required<ReportView>();
  /** The worker's draft: status and recommendations can be chosen; the supervisor column is greyed. */
  readonly editable = input(false);
  readonly status = model('');
  readonly recommendations = model<Record<string, string>>({});

  private readonly fields = computed(() => this.report().purposeFields);
  protected readonly statusTable = computed(() => this.fields()?.workerStatusTable || 'intake-worker-status');
  protected readonly statusFixed = computed(() => this.fields()?.workerStatusFixed === true);
  protected readonly recommendationTable = computed(
    () => this.fields()?.recommendationTable || 'intake-recommendation',
  );
  protected readonly recommendationFixed = computed(() => this.fields()?.recommendationFixed === true);
  protected readonly complaintType = computed(() => {
    const c = this.fields()?.complaintType;
    return c ? this.codes.label('intake-complaint-type', c) : '';
  });

  constructor() {
    effect(() => {
      const tables = [
        this.statusTable(),
        this.recommendationTable(),
        'intake-complaint-type',
        this.fields()?.supervisorStatusTable || 'intake-supervisor-status',
      ];
      untracked(() => void this.codes.load(...tables));
    });
    // A Status list of one value ("Review", the only one the video shows) starts chosen; a fixed
    // Status is always its list's first value.
    effect(() => {
      const statuses = this.codes.options(this.statusTable());
      if (!this.editable() || !statuses.length) return;
      if (this.statusFixed() || (statuses.length === 1 && !untracked(this.status)))
        this.status.set(statuses[0]!.key);
    });
    // A fixed recommendation ("Progress ROA") is set on every row.
    effect(() => {
      const options = this.codes.options(this.recommendationTable());
      if (!this.editable() || !this.recommendationFixed() || !options.length) return;
      const rows = this.report().decisionRows ?? [];
      untracked(() =>
        this.recommendations.set(Object.fromEntries(rows.map((r) => [r.subType, options[0]!.key]))),
      );
    });
    effect(() => {
      const tables = new Set((this.report().decisionRows ?? []).map((r) => r.codeTable));
      untracked(() => {
        for (const t of tables) if (!this.codes.options(t).length) void this.codes.load(t);
      });
    });
  }

  protected choose(subType: string, code: string): void {
    const next = { ...this.recommendations() };
    if (code) next[subType] = code;
    else delete next[subType];
    this.recommendations.set(next);
  }

  /** The supervisor's decision in the purpose's words where it has them ("Recommended to close ROA CPS"). */
  protected supervisorDecision(): string {
    const r = this.report();
    const d = r.decision;
    if (!d) return '—';
    return r.intake.decisionLabels?.[d] ?? this.codes.label('intake-recommendation', d);
  }
}
