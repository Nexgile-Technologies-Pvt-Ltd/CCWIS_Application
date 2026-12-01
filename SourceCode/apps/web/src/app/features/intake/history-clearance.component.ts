import {
  ChangeDetectionStrategy,
  Component,
  Injectable,
  inject,
  input,
  type OnInit,
  signal,
} from '@angular/core';
import { shortDate, shortDateTime } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';

interface Clearance {
  persons: {
    personId: string;
    name: string;
    reports: {
      reportNumber: string;
      receivedAt: string;
      purpose: string;
      roles: string[];
      decision: string | null;
      pathway: string | null;
      caseNumber: string | null;
      disposition: string | null;
      findings: { type: string; as: string; finding: string | null }[];
    }[];
  }[];
}

/**
 * CPS-029 (client defects 2026-11): the last clearance run for each report in this session, so the
 * results are still there when the worker leaves the History clearance tab and comes back.
 */
@Injectable({ providedIn: 'root' })
export class HistoryClearanceResults {
  private readonly runs = new Map<string, { result: Clearance; at: number }>();
  get(reportId: string) {
    return this.runs.get(reportId) ?? null;
  }
  set(reportId: string, result: Clearance): void {
    this.runs.set(reportId, { result, at: Date.now() });
  }
}

/**
 * CPS history clearance (increment 98; CJAMS "CPS History Clearance" request type): each person on
 * the report with their earlier reports, the decision, the investigation and the findings that name
 * them. Run on request, as it reads across reports.
 */
@Component({
  selector: 'ccwis-history-clearance',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card" aria-labelledby="hc-h">
      <header><h2 id="hc-h">CPS history clearance</h2></header>
      <div class="ds-card-body ds-stack">
        @if (problem(); as e) {
          <p class="ds-error" role="alert">{{ e }}</p>
        }
        @if (result(); as r) {
          @for (p of r.persons; track p.personId) {
            <div>
              <h3 class="h3">{{ p.name }}</h3>
              @if (p.reports.length) {
                <ul class="items">
                  @for (x of p.reports; track x.reportNumber) {
                    <li>
                      <strong>{{ x.reportNumber }}</strong>
                      <span class="ds-muted">
                        · {{ date(x.receivedAt) }} · {{ x.roles.map(role).join(', ') }} ·
                        {{ x.decision ? codes.label('screening-recommendation', x.decision) : 'Not decided' }}
                        @if (x.caseNumber) {
                          · case {{ x.caseNumber }}{{ x.disposition ? ' · ' + x.disposition : '' }}
                        }
                      </span>
                      @for (f of x.findings; track $index) {
                        <span class="ds-muted">
                          · {{ codes.label('maltreatment-type', f.type) }} ({{ f.as }}):
                          {{ f.finding ? codes.label('finding', f.finding) : 'no finding yet' }}</span
                        >
                      }
                    </li>
                  }
                </ul>
              } @else {
                <p class="ds-muted">No earlier reports.</p>
              }
            </div>
          } @empty {
            <p class="ds-muted">Add people to the report first.</p>
          }
          <p class="ds-muted small">Run at {{ ranAt() }}.</p>
          <button type="button" class="ds-btn" [disabled]="busy()" (click)="run()">
            Run the history clearance again
          </button>
        } @else {
          <button type="button" class="ds-btn" [disabled]="busy()" (click)="run()">
            Run the history clearance
          </button>
        }
      </div>
    </section>
  `,
})
export class HistoryClearanceComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly kept = inject(HistoryClearanceResults);
  protected readonly ranAt = signal('');
  protected readonly codes = inject(CodeLabels);
  readonly reportId = input.required<string>();

  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly result = signal<Clearance | null>(null);
  protected readonly date = shortDate;
  protected readonly role = (r: string) => this.codes.label('participant-role', r);

  constructor() {
    void this.codes.load('screening-recommendation', 'maltreatment-type', 'finding', 'participant-role');
  }

  /** CPS-029: the results of an earlier run in this session show again. */
  ngOnInit(): void {
    const earlier = this.kept.get(this.reportId());
    if (earlier) {
      this.result.set(earlier.result);
      this.ranAt.set(shortDateTime(new Date(earlier.at).toISOString()));
    }
  }

  protected async run(): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      const result = await this.api.intakeGet<Clearance>(`reports/${this.reportId()}/history-clearance`);
      this.kept.set(this.reportId(), result);
      this.result.set(result);
      this.ranAt.set(shortDateTime(new Date(Date.now()).toISOString()));
    } catch (err) {
      this.problem.set(toProblem(err).message);
    } finally {
      this.busy.set(false);
    }
  }
}
