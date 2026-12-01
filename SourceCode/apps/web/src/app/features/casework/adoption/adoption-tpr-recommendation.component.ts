import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnChanges,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AlertComponent, IconComponent } from '@ccwis/design/angular';
import type { AdoptionStepperView } from '../../../core/api/adoption-types';
import { CcwisApi } from '../../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../../core/api/api';
import { CodeLabels } from '../../../shared/labels';

/**
 * Increment 280 (ADP1-13, ADP1-30, ADP2-32, ADP3-22, ADP4-21, ADP4-33): stop 1, the TPR
 * recommendation checklist. The four starred items come from the records (court order of TPR,
 * petition for TPR, court hearing, primary plan adoption) and cannot be ticked here; the worker ticks
 * the two worker items and chooses the reason. Save is refused until the starred items hold, with a
 * message under each one; once saved the stop is read-only.
 */
@Component({
  selector: 'ccwis-adoption-tpr-recommendation',
  imports: [FormsModule, RouterLink, AlertComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let v = view();
    @let r = v.tprRecommendation;
    <form class="ds-form-group tpr" (ngSubmit)="save()" aria-labelledby="tpr-h">
      <h3 id="tpr-h" class="legend"><ds-icon name="flag" [size]="20" />TPR recommendation checklist</h3>
      @if (r.saved) {
        <p class="ds-hint">
          <ds-icon name="lock" [size]="18" /> Recommended{{ r.savedByName ? ' by ' + r.savedByName : '' }}.
          The recommendation is read-only.
        </p>
      } @else if (editable() && missing().length) {
        <ds-alert type="info" heading="Court records needed first">
          <p>
            The starred items come from the court records and the permanency plan. Record them first.
            <a [routerLink]="['/app/casework/cases', v.caseId]" [queryParams]="{ tab: 'court' }"
              >Open the Court tab</a
            >
          </p>
        </ds-alert>
      }
      <div class="items">
        @for (i of r.items; track i.key) {
          <div class="item">
            <label class="ds-check">
              <input type="checkbox" [checked]="i.met" disabled [attr.aria-describedby]="'tpr-m-' + i.key" />
              {{ i.label }} <span class="ds-req" aria-hidden="true">*</span
              ><span class="sr-only"> (required, from the records)</span>
            </label>
            <span class="err" [id]="'tpr-m-' + i.key">{{ error(i.key) }}</span>
          </div>
        }
        <div class="item">
          <label class="ds-check">
            <input type="checkbox" name="inCare" [(ngModel)]="inCare15of22" [disabled]="!editable()" />
            Child in care 15 out of the last 22 months / Court has waived reunification efforts
          </label>
        </div>
        <div class="item">
          <label class="ds-check">
            <input type="checkbox" name="unknown" [(ngModel)]="parentUnknown" [disabled]="!editable()" />
            Information for either parent is unknown
          </label>
        </div>
      </div>
      <div class="ds-field reason">
        <label for="tpr-reason">Reason for recommendation <span class="ds-req">(required)</span></label>
        <select
          id="tpr-reason"
          name="reason"
          [(ngModel)]="reason"
          [disabled]="!editable()"
          [attr.aria-invalid]="error('recommendationReason') ? true : null"
          aria-describedby="tpr-m-reason"
        >
          <option value="">Choose…</option>
          @for (o of codes.options('tpr-recommendation-reason'); track o.key) {
            <option [value]="o.key">{{ o.label }}</option>
          }
        </select>
        <span class="err" id="tpr-m-reason">{{ error('recommendationReason') }}</span>
      </div>
      @if (problem(); as p) {
        <ds-alert type="error" heading="The recommendation was not saved" [reference]="p.reference">
          <p>{{ p.message }}</p>
        </ds-alert>
      }
      @if (editable()) {
        <div class="ds-form-actions">
          <button type="submit" class="ds-btn primary" [disabled]="busy()">
            <ds-icon name="check" [size]="18" /> Save
          </button>
        </div>
      }
    </form>
  `,
  styles: `
    .tpr {
      display: grid;
      gap: 0.75rem;
    }
    .legend {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin: 0;
      font-size: 1.125rem;
    }
    .items {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
      gap: 0.5rem 1.5rem;
    }
    .err {
      display: block;
      color: var(--error-text, var(--error));
      font-size: 0.875rem;
    }
    .err:empty {
      display: none;
    }
    .reason {
      max-width: 28rem;
    }
  `,
})
export class AdoptionTprRecommendationComponent implements OnChanges {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly view = input.required<AdoptionStepperView>();
  /** The recommendation saved: the page reloads and shows the message. */
  readonly saved = output<string>();

  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected inCare15of22 = false;
  protected parentUnknown = false;
  protected reason = '';
  private started = false;

  protected readonly editable = computed(() => this.view().canWork && !this.view().tprRecommendation.saved);
  protected readonly missing = computed(() => this.view().tprRecommendation.items.filter((i) => !i.met));

  constructor() {
    void this.codes.load('tpr-recommendation-reason');
  }

  ngOnChanges(): void {
    // The saved answers show read-only; a draft the worker is editing is kept across reloads.
    const a = this.view().tprRecommendation.answers;
    if (a || !this.started) {
      this.inCare15of22 = a?.inCare15of22 ?? false;
      this.parentUnknown = a?.parentUnknown ?? false;
      this.reason = a?.recommendationReason ?? '';
      this.started = true;
    }
  }

  /** The message under an item or the reason (ADP1-30), from the last refused save. */
  protected error(field: string): string {
    return this.problem()?.details.find((d) => d.field === field)?.message ?? '';
  }

  protected async save(): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      const res = await this.api.casework<{ message: string }>(
        `adoptions/${this.view().id}/tpr-recommendation`,
        {
          answers: {
            inCare15of22: this.inCare15of22,
            parentUnknown: this.parentUnknown,
            recommendationReason: this.reason || null,
          },
        },
      );
      this.saved.emit(res.message);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
