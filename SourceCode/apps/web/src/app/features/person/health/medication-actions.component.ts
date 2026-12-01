import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { healthSubsection, type MedicationRefill, ValidationError } from '@ccwis/contracts';
import { AlertComponent, IconComponent } from '@ccwis/design/angular';
import { toProblem } from '../../../core/api/api';
import { type HealthAuditEntry, PersonHealthApi } from '../../../core/api/person-health-api';
import { agencyToday } from '../../../core/session/session.service';
import { CodeLabels } from '../../../shared/labels';
import type { HealthRow } from './health-defs';
import { HealthEntryFormComponent } from './health-entry-form.component';

const day = (v: string | null | undefined) => {
  if (!v) return '—';
  const [y, m, d] = v.slice(0, 10).split('-');
  return `${m}/${d}/${y}`;
};

/**
 * Video 10 validation (217, spec C-2.5): a medication's row actions beside edit and delete: Refill
 * (a dated refill with quantity and pharmacy), Medication change (the current one is discontinued
 * that day with the reason and the new one is added, linked both ways) and Audit log (every
 * captured change of the record: when, who, which field from and to).
 */
@Component({
  selector: 'ccwis-medication-actions',
  imports: [FormsModule, AlertComponent, IconComponent, HealthEntryFormComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let r = row();
    @if (refills().length) {
      <h4>Refills</h4>
      <ul>
        @for (f of refills(); track $index) {
          <li>
            {{ day(f.refilledOn) }}{{ f.quantity ? ' · quantity ' + f.quantity : ''
            }}{{ f.pharmacy ? ' · ' + f.pharmacy : '' }}{{ f.note ? ' · ' + f.note : '' }}
          </li>
        }
      </ul>
    }
    @if (problem(); as e) {
      <ds-alert type="error" heading="That did not work"
        ><p>{{ e }}</p></ds-alert
      >
    }
    <div class="row">
      @if (canEdit() && !r.toOn) {
        <button type="button" class="ds-btn" (click)="open.set('refill')">
          <ds-icon name="autorenew" [size]="18" /> Refill this medication
        </button>
        <button type="button" class="ds-btn" (click)="open.set('change')">
          <ds-icon name="loop" [size]="18" /> Medication change
        </button>
      }
      <button type="button" class="ds-btn" (click)="showLog()">
        <ds-icon name="history" [size]="18" /> Show the audit log
      </button>
    </div>
    @if (open() === 'refill') {
      <form class="row" (ngSubmit)="refill()">
        <div class="ds-field">
          <label for="med-refill-on">Refill date <span class="ds-req">(required)</span></label>
          <input id="med-refill-on" name="refilledOn" type="date" [max]="today" [(ngModel)]="refillOn" />
        </div>
        <div class="ds-field">
          <label for="med-refill-qty">Quantity</label>
          <input id="med-refill-qty" name="quantity" type="number" min="1" [(ngModel)]="quantity" />
        </div>
        <div class="ds-field">
          <label for="med-refill-pharmacy">Pharmacy</label>
          <input id="med-refill-pharmacy" name="pharmacy" maxlength="200" [(ngModel)]="pharmacy" />
        </div>
        <button type="submit" class="ds-btn primary" [disabled]="!refillOn">Save the refill</button>
        <button type="button" class="ds-btn" (click)="open.set(null)">Cancel</button>
      </form>
    }
    @if (open() === 'change') {
      <div class="row">
        <div class="ds-field">
          <label for="med-change-on">Date of the change <span class="ds-req">(required)</span></label>
          <input id="med-change-on" name="changedOn" type="date" [max]="today" [(ngModel)]="changedOn" />
        </div>
        <div class="ds-field">
          <label for="med-change-reason"
            >Why the medication stopped <span class="ds-req">(required)</span></label
          >
          <select id="med-change-reason" name="stopReason" [(ngModel)]="stopReason">
            <option value="">Choose…</option>
            @for (o of codes.options('medication-stop-reason'); track o.key) {
              <option [value]="o.key">{{ o.label }}</option>
            }
          </select>
        </div>
      </div>
      @if (def(); as d) {
        <ccwis-health-entry-form
          [def]="d"
          [personId]="personId()"
          legend="The new medication"
          [send]="sendChange"
          (saved)="changed.emit('Medication changed.')"
          (cancelled)="open.set(null)"
        />
      }
    }
    @if (log(); as entries) {
      <table class="ds-table">
        <caption>
          Audit log
        </caption>
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">Who</th>
            <th scope="col">What changed</th>
          </tr>
        </thead>
        <tbody>
          @for (e of entries; track $index) {
            <tr>
              <td>{{ when(e.at) }}</td>
              <td>{{ e.by }}</td>
              <td>
                @if (e.action === 'insert') {
                  Recorded
                } @else {
                  @for (c of e.changes; track $index) {
                    <div>{{ c.field }}: {{ c.from || '—' }} → {{ c.to || '—' }}</div>
                  } @empty {
                    No field changed
                  }
                }
              </td>
            </tr>
          }
        </tbody>
      </table>
    }
  `,
  styles: `
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      align-items: end;
      margin: 0.5rem 0;
    }
    h4 {
      margin: 0.5rem 0 0.25rem;
    }
    table {
      width: 100%;
    }
  `,
})
export class MedicationActionsComponent {
  private readonly api = inject(PersonHealthApi);
  protected readonly codes = inject(CodeLabels);
  readonly row = input.required<HealthRow>();
  readonly personId = input.required<string>();
  readonly canEdit = input(false);
  readonly changed = output<string>();

  protected readonly day = day;
  protected readonly today = agencyToday();
  protected readonly def = computed(() => healthSubsection('medication') ?? null);
  protected readonly open = signal<'refill' | 'change' | null>(null);
  protected readonly problem = signal('');
  protected readonly log = signal<HealthAuditEntry[] | null>(null);
  protected readonly refills = computed(
    () =>
      ((this.row().values['refills'] as MedicationRefill[] | undefined) ?? []) as readonly MedicationRefill[],
  );
  protected refillOn = '';
  protected quantity: number | null = null;
  protected pharmacy = '';
  protected changedOn = agencyToday();
  protected stopReason = 'changed';

  protected when(at: string): string {
    return new Date(at).toLocaleString();
  }

  protected async refill(): Promise<void> {
    this.problem.set('');
    try {
      await this.api.refill(
        this.personId(),
        this.row().id,
        {
          refilledOn: this.refillOn,
          ...(this.quantity ? { quantity: Number(this.quantity) } : {}),
          ...(this.pharmacy.trim() ? { pharmacy: this.pharmacy.trim() } : {}),
        },
        this.row().version,
      );
      this.open.set(null);
      this.changed.emit('Refill saved.');
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  /** The change sends the new medication with the date and reason; the form shows refusals. */
  protected readonly sendChange = (medication: Record<string, unknown>) => {
    if (!this.changedOn || !this.stopReason)
      return Promise.reject(
        new ValidationError('Enter the date of the change and why the medication stopped.', [
          { field: 'changedOn', code: 'REQUIRED', message: 'Enter the date of the change and the reason.' },
        ]),
      );
    return this.api.change(
      this.personId(),
      this.row().id,
      { changedOn: this.changedOn, stopReason: this.stopReason, medication },
      this.row().version,
    );
  };

  protected async showLog(): Promise<void> {
    this.problem.set('');
    try {
      this.log.set(await this.api.auditLog(this.personId(), this.row().id));
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }
}
