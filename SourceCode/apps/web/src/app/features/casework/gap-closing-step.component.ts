import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { AlertComponent, ConfirmDialogComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { GapClosingCheck } from '../../core/api/guardianship-types';
import type { GapStepComponent, GapStepContext } from './guardianship-steps';

/** The finalisation guards the closing checklist's own items already show (home study, court order). */
const SHOWN_BY_ITEMS = new Set(['suitability', 'court-order']);

/**
 * Increment 270 (GAP2-19, GAP3-9; Q6): the closing checklist. Five items: the home study is the
 * worker's tick (with the reminder to upload its document), the court's award of custody and
 * guardianship and the end of every placement and removal come from the records (all three
 * required), and the living arrangements and service logs are met when none is open, or ended by
 * the save. Print, Clear (the worker's tick) and Save, enabled when every item is met. Saving grants
 * the guardianship (it replaces "Finalise the guardianship", with the same checks, listed when one
 * is not met) and opens the Subsidy rate step.
 */
@Component({
  selector: 'ccwis-gap-closing-step',
  imports: [AlertComponent, ConfirmDialogComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let c = context();
    @if (c.guardianship.documents; as d) {
      @if (problem(); as p) {
        <ds-alert type="error" heading="That did not work" [reference]="p.reference">
          @for (x of p.details; track $index) {
            <p>{{ x.message }}</p>
          } @empty {
            <p>{{ p.message }}</p>
          }
        </ds-alert>
      }
      @if (d.closing.completedOn) {
        <ds-alert type="success" heading="Closing checklist saved">
          <p>Saved {{ date(d.closing.completedOn) }}. The guardianship is granted.</p>
        </ds-alert>
      }
      <fieldset class="ds-form-group closing">
        <legend><ds-icon name="check_circle" [size]="20" />Closing checklist</legend>
        <ul role="list">
          @for (x of d.closing.checks; track x.key) {
            <li>
              <label class="ds-check">
                <input
                  type="checkbox"
                  [checked]="ticked(x)"
                  [disabled]="!x.manual || !canEdit()"
                  [attr.aria-describedby]="'gcl-' + x.key"
                  (change)="tick($event)"
                />
                {{ x.label }}
                @if (x.required) {
                  <span class="ds-req">(required)</span>
                }
              </label>
              <p class="ds-muted" [id]="'gcl-' + x.key">{{ hint(x) }}</p>
            </li>
          }
        </ul>
        @if (homeStudy() && canEdit()) {
          <ds-alert type="info" heading="Home study document">
            <p>Please make sure the caregiver's comprehensive home study document is uploaded.</p>
          </ds-alert>
        }
      </fieldset>
      @if (canEdit() && guards().length) {
        <ds-alert type="warning" heading="Saving also needs">
          <ul>
            @for (g of guards(); track g.key) {
              <li>{{ g.label }}: {{ g.detail }}</li>
            }
          </ul>
        </ds-alert>
      }
      <div class="bar no-print">
        <button type="button" class="ds-btn" (click)="print()">
          <ds-icon name="print" [size]="18" /> Print
        </button>
        @if (c.editable && !d.closing.completedOn) {
          <button type="button" class="ds-btn" [disabled]="busy() || !homeStudy()" (click)="clear()">
            Clear
          </button>
          <button
            type="button"
            class="ds-btn primary"
            [disabled]="busy() || !canSave()"
            (click)="confirm().open()"
          >
            Save the closing checklist
          </button>
        }
      </div>
      <ds-confirm-dialog
        heading="Save the closing checklist?"
        confirmLabel="Save and grant the guardianship"
        (confirmed)="save()"
      >
        <p>Saving the closing checklist grants the guardianship.</p>
        @if (ending(); as e) {
          <p>{{ e }}</p>
        }
        <p>The Subsidy rate step opens next.</p>
      </ds-confirm-dialog>
    }
  `,
  styles: `
    .closing ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: var(--space-3);
    }
    .bar {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
      margin-top: var(--space-3);
    }
    .closing li p {
      margin: 0 0 0 var(--space-6);
    }
  `,
})
export class GapClosingStepComponent implements GapStepComponent {
  private readonly api = inject(CcwisApi);
  readonly context = input.required<GapStepContext>();
  protected readonly confirm = viewChild.required(ConfirmDialogComponent);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly date = shortDate;

  private readonly checks = computed(() => this.context().guardianship.documents?.closing.checks ?? []);
  /** The worker's home study tick, starting from the saved one. */
  protected readonly homeStudy = linkedSignal(
    () => this.context().guardianship.documents?.closing.homeStudyConfirmed ?? false,
  );
  protected readonly canEdit = computed(
    () => this.context().editable && !this.context().guardianship.documents?.closing.completedOn,
  );
  /** The finalisation checks not shown by the items that are not met yet. */
  protected readonly guards = computed(() =>
    (this.context().guardianship.checks ?? []).filter((g) => !g.met && !SHOWN_BY_ITEMS.has(g.key)),
  );
  protected readonly canSave = computed(
    () =>
      this.canEdit() &&
      this.homeStudy() &&
      this.guards().length === 0 &&
      this.checks().every((x) => x.manual || x.met || x.endsOnSave),
  );
  /** What the save ends, in words, when records are still open. */
  protected readonly ending = computed(() => {
    const open = this.checks()
      .filter((x) => x.endsOnSave)
      .map((x) => (x.key === 'logs-ended' ? 'service logs' : 'living arrangements'));
    return open.length ? `It also ends the child's open ${open.join(' and ')}.` : '';
  });

  protected ticked(x: GapClosingCheck): boolean {
    return x.manual ? this.homeStudy() : x.met;
  }

  protected hint(x: GapClosingCheck): string {
    if (x.manual) return this.homeStudy() ? 'Ticked by you' : 'Tick when the home study is complete';
    return `From the records: ${x.detail}`;
  }

  protected tick(event: Event): void {
    this.homeStudy.set((event.target as HTMLInputElement).checked);
  }

  protected clear(): void {
    this.homeStudy.set(false);
    this.problem.set(null);
  }

  protected print(): void {
    window.print();
  }

  protected async save(): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      await this.api.casework(`guardianships/${this.context().guardianship.id}/closing`, {
        homeStudyConfirmed: this.homeStudy(),
      });
      await this.context().reload('Closing checklist saved. The guardianship is granted.');
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
