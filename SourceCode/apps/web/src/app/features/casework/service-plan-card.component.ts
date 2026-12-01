import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconComponent, shortDate, StatusChipComponent } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { PlanHistoryRow, ServiceCaseView, ServicePlanRow } from '../../core/api/casework-types';
import { problemText, toProblem } from '../../core/api/api';
import { agencyToday } from '../../core/session/session.service';
import { statusOf } from '../../shared/labels';

type Plan = NonNullable<ServiceCaseView['plan']>;

/**
 * Increment 236 (out-of-home spec part B, B12; gap Q-A12): the plans grid SELECT PLAN / SERVICE PLAN
 * / EFFECTIVE DATE / END DATE / SUPERVISOR APPROVAL DATE / ACTION, one row per plan of the case, and
 * the card of the chosen plan: goal progress %, Total / Achieved / Not Achieved / In Progress, the
 * next 6-monthly review, and Delete, Import, Close Plan (demo validation video 3), Service Plan
 * Versions and History.
 */
@Component({
  selector: 'ccwis-service-plan-card',
  imports: [FormsModule, IconComponent, StatusChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (problem(); as e) {
      <p class="ds-error" role="alert">{{ e }}</p>
    }
    @if (plans().length) {
      <h3 class="h3" id="spg-h">Service plans</h3>
      <div class="wrap" tabindex="0" role="region" aria-labelledby="spg-h">
        <table class="grid" aria-labelledby="spg-h">
          <thead>
            <tr>
              <th scope="col">Select plan</th>
              <th scope="col">Service plan</th>
              <th scope="col">Effective date</th>
              <th scope="col">End date</th>
              <th scope="col">Supervisor approval date</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            @for (r of plans(); track r.seriesId) {
              <tr [class.chosen]="r.seriesId === selected()">
                <td>
                  <input
                    type="radio"
                    name="sp-select"
                    [id]="'sp-sel-' + r.seriesId"
                    [checked]="r.seriesId === selected()"
                    (change)="choose.emit(r)"
                  />
                  <label class="sr-only" [for]="'sp-sel-' + r.seriesId"
                    >Select {{ r.name || 'service plan' }}</label
                  >
                </td>
                <th scope="row">{{ r.name || 'Service plan' }}</th>
                <td>{{ r.startOn ? date(r.startOn) : '—' }}</td>
                <td>{{ r.endOn ? date(r.endOn) : '—' }}</td>
                <td>{{ r.approvedOn ? date(r.approvedOn) : '—' }}</td>
                <td>
                  <button type="button" class="ds-btn small" (click)="choose.emit(r)">
                    <ds-icon name="visibility" [size]="16" /> View<span class="sr-only">
                      {{ r.name || 'service plan' }}</span
                    >
                  </button>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
    @if (plan(); as p) {
      <section class="card" aria-labelledby="spc-h">
        <div class="top">
          <h3 class="h3" id="spc-h">{{ p.name || 'Service plan' }}</h3>
          <ds-status-chip [label]="statusOf(p.status).label" [tone]="statusOf(p.status).tone" />
        </div>
        <p class="ds-muted">
          Version {{ p.versionNo }}
          @if (p.startOn) {
            · {{ date(p.startOn) }} to {{ p.endOn ? date(p.endOn) : '—' }}
          }
          @if (p.restricted) {
            · <strong>Restricted</strong>
          }
        </p>
        @let g = progress();
        <div class="progress">
          <label for="spc-pr">Goal progress</label>
          <progress id="spc-pr" max="100" [value]="g.percent">{{ g.percent }}%</progress>
          <span class="pct">{{ g.percent }}%</span>
        </div>
        <ul class="tiles" aria-label="Goals by status">
          <li>
            <span class="n">{{ g.total }}</span> Total
          </li>
          <li>
            <span class="n">{{ g.achieved }}</span> Achieved
          </li>
          <li>
            <span class="n">{{ g.notAchieved }}</span> Not Achieved
          </li>
          <li>
            <span class="n">{{ g.inProgress }}</span> In Progress
          </li>
        </ul>
        @if (p.reviewDueOn) {
          <p [class.ds-error]="overdue()">
            <ds-icon name="event" [size]="16" />
            {{ overdue() ? 'Overdue: the 6-monthly review was due' : 'Next 6-monthly review due' }}
            {{ date(p.reviewDueOn) }}
          </p>
        }
        <div class="ds-row-actions">
          @if (canWork() && deletable()) {
            <button type="button" class="ds-btn small danger" [disabled]="busy()" (click)="remove()">
              <ds-icon name="delete" [size]="16" /> Delete<span class="sr-only"> {{ p.name }}</span>
            </button>
          }
          @if (canWork() && editable()) {
            <button
              type="button"
              class="ds-btn small"
              [attr.aria-expanded]="importing()"
              (click)="importing.set(!importing())"
            >
              <ds-icon name="file_download" [size]="16" /> Import
            </button>
          }
          @if (canWork() && closable()) {
            <button
              type="button"
              class="ds-btn small"
              [attr.aria-expanded]="closing()"
              (click)="closing.set(!closing())"
            >
              <ds-icon name="lock" [size]="16" /> Close plan
            </button>
          }
          <button
            type="button"
            class="ds-btn small"
            [attr.aria-expanded]="versionsShown()"
            (click)="toggleVersions.emit()"
          >
            <ds-icon name="list" [size]="16" /> Service plan versions
          </button>
          <button
            type="button"
            class="ds-btn small"
            [attr.aria-expanded]="!!history()"
            (click)="showHistory()"
          >
            <ds-icon name="history" [size]="16" /> History
          </button>
        </div>
        @if (closing()) {
          <form class="row" (ngSubmit)="closePlan()" aria-label="Close Plan">
            <p class="ds-muted">
              Close {{ p.name || 'this plan' }}? Its end date becomes today; its goals can then be imported
              into a later plan.
            </p>
            <button type="submit" class="ds-btn small primary" [disabled]="busy()">Close the plan</button>
            <button type="button" class="ds-btn small" (click)="closing.set(false)">Cancel</button>
          </form>
        }
        @if (importing()) {
          <form class="row" (ngSubmit)="importPlan()" aria-label="Import closed plan">
            <div class="ds-field">
              <label for="spc-imp">Closed plan</label>
              <select id="spc-imp" name="spcImp" [(ngModel)]="fromPlanId">
                <option value="">Choose…</option>
                @for (r of closedPlans(); track r.seriesId) {
                  <option [value]="r.currentVersionId">
                    {{ r.name || 'Service plan' }} ({{ r.endOn ? 'ended ' + date(r.endOn) : 'ended' }})
                  </option>
                }
              </select>
            </div>
            <button type="submit" class="ds-btn small primary" [disabled]="busy() || !fromPlanId">
              Import
            </button>
            @if (!closedPlans().length) {
              <p class="ds-muted">
                No closed plan on this case: a plan is closed when it was approved and its end date has
                passed.
              </p>
            }
          </form>
        }
        @if (history(); as h) {
          <h4 class="h4" id="spc-hi">History</h4>
          <div class="wrap" tabindex="0" role="region" aria-labelledby="spc-hi">
            <table class="grid" aria-labelledby="spc-hi">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">What</th>
                  <th scope="col">Version</th>
                  <th scope="col">By</th>
                  <th scope="col">Note</th>
                </tr>
              </thead>
              <tbody>
                @for (e of h; track $index) {
                  <tr>
                    <td>{{ date(e.at) }}</td>
                    <td>{{ e.label }}</td>
                    <td>{{ e.versionNo ?? '—' }}</td>
                    <td>{{ e.by || '—' }}</td>
                    <td>{{ e.note || '—' }}</td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="5">No history yet.</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    }
  `,
  styles: `
    .wrap {
      overflow-x: auto;
    }
    .grid {
      width: 100%;
      border-collapse: collapse;
    }
    .grid th,
    .grid td {
      text-align: left;
      vertical-align: top;
      padding: 0.4rem 0.5rem;
      border-bottom: 1px solid var(--border);
    }
    .grid th[scope='row'] {
      font-weight: 600;
    }
    tr.chosen {
      background: var(--primary-subtle);
    }
    .card {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 0.75rem 1rem;
      margin-top: 0.75rem;
    }
    .top {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
      justify-content: space-between;
    }
    .progress {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }
    progress {
      flex: 1 1 10rem;
      max-width: 20rem;
      accent-color: var(--primary);
    }
    .pct {
      font-weight: 700;
    }
    .tiles {
      list-style: none;
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      padding: 0;
      margin: 0.5rem 0;
    }
    .tiles li {
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      padding: 0.4rem 0.8rem;
    }
    .tiles .n {
      font-weight: 700;
      font-size: 1.2rem;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      align-items: flex-end;
    }
  `,
})
export class ServicePlanCardComponent {
  private readonly api = inject(CcwisApi);
  readonly plans = input<readonly ServicePlanRow[]>([]);
  /** The chosen plan's latest version (the case view's `plan`, or the plan read on SELECT PLAN). */
  readonly plan = input<Plan | null>(null);
  readonly versions = input<ServiceCaseView['planVersions']>([]);
  readonly canWork = input(false);
  readonly versionsShown = input(true);
  readonly choose = output<ServicePlanRow>();
  readonly toggleVersions = output<void>();
  readonly changed = output<string>();

  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly importing = signal(false);
  protected readonly history = signal<PlanHistoryRow[] | null>(null);
  protected fromPlanId = '';
  protected readonly date = shortDate;
  protected readonly statusOf = statusOf;

  protected readonly selected = computed(() => this.plan()?.seriesId ?? '');
  protected readonly progress = computed(
    () => this.plan()?.progress ?? { total: 0, achieved: 0, notAchieved: 0, inProgress: 0, percent: 0 },
  );
  protected readonly overdue = computed(() => {
    const due = this.plan()?.reviewDueOn;
    return Boolean(due && due < agencyToday());
  });
  /** No version of the plan went to the supervisor (the server checks it again). */
  protected readonly deletable = computed(
    () =>
      this.plan()?.status === 'draft' && this.versions().every((v) => v.status === 'draft' && !v.submittedAt),
  );
  protected readonly editable = computed(() => {
    const s = this.plan()?.status;
    return s === 'draft' || s === 'returned';
  });
  protected readonly closedPlans = computed(() =>
    this.plans().filter((r) => r.closed && r.seriesId !== this.selected()),
  );
  /**
   * Demo validation video 3 (C-296, D-28; frame f0112 shows Delete, Import and Close Plan as three
   * links): an approved plan that is still running can be closed (the server checks it again).
   */
  protected readonly closable = computed(() => {
    const row = this.plans().find((r) => r.seriesId === this.selected());
    return this.plan()?.status === 'approved' && !!row && !row.closed;
  });
  protected readonly closing = signal(false);

  protected closePlan = () =>
    this.run(async () => {
      await this.api.casework(`plans/${this.plan()!.id}/close`);
      this.closing.set(false);
    }, 'Service plan closed.');

  protected remove = () =>
    this.run(() => this.api.casework(`plans/${this.plan()!.id}/delete-plan`), 'Service plan deleted.');

  protected importPlan = () =>
    this.run(async () => {
      await this.api.casework(`plans/${this.plan()!.id}/import`, { fromPlanId: this.fromPlanId });
      this.importing.set(false);
      this.fromPlanId = '';
    }, 'Closed plan imported.');

  protected async showHistory(): Promise<void> {
    if (this.history()) {
      this.history.set(null);
      return;
    }
    this.problem.set('');
    try {
      this.history.set(await this.api.caseworkGet<PlanHistoryRow[]>(`plans/${this.plan()!.id}/history`));
    } catch (err) {
      this.problem.set(problemText(toProblem(err)));
    }
  }

  private async run(work: () => Promise<unknown>, message: string): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      await work();
      this.history.set(null);
      this.changed.emit(message);
    } catch (err) {
      this.problem.set(problemText(toProblem(err)));
    } finally {
      this.busy.set(false);
    }
  }
}
