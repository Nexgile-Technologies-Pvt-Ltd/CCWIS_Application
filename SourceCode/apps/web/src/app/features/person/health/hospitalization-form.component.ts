import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent } from '@ccwis/design/angular';
import { CcwisApi } from '../../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../../core/api/api';
import type { HospitalizationDetails } from '../../../core/api/person-types';
import { agencyToday } from '../../../core/session/session.service';
import { CodeLabels } from '../../../shared/labels';

type Field =
  | 'erVisitOn'
  | 'admittedOn'
  | 'hospitalName'
  | 'hospitalizationType'
  | 'reason'
  | 'overstay'
  | 'overstayStartOn'
  | 'overstayReason'
  | 'dischargedOn';

/** The server names a detail `details.hospitalization.<field>`; the form shows it under that field. */
const PREFIX = 'details.hospitalization.';

/**
 * Increment 230 (OOH-D-46): "+ Add hospitalization" on Health › Hospitalization. The same fields as
 * the grid and view; the server checks codes and dates and derives the record's period, provider and
 * description. Errors: a summary that takes focus, and each message under its field.
 */
@Component({
  selector: 'ccwis-hospitalization-form',
  imports: [FormsModule, AlertComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="sub" (ngSubmit)="save()" novalidate>
      <fieldset class="ds-form-group">
        <legend><ds-icon name="medical_services" [size]="20" />Add hospitalization</legend>
        @if (problem(); as p) {
          <div #summary tabindex="-1">
            <ds-alert type="error" heading="The hospitalization was not saved" [reference]="p.reference">
              <p>{{ p.message }}</p>
              @for (e of p.details; track $index) {
                <p>{{ e.message }}</p>
              }
            </ds-alert>
          </div>
        }
        <p class="ds-hint" id="hosp-dates-hint">Enter the ER visit date, the admission date or both.</p>
        <fieldset class="ds-form-group" data-fg="off">
          <legend><ds-icon name="local_hospital" [size]="20" />Hospital stay</legend>
          <div class="grid">
            <div class="ds-field">
              <label for="hosp-er">ER visit date</label>
              <input
                id="hosp-er"
                name="erVisitOn"
                type="date"
                [max]="today"
                [(ngModel)]="draft.erVisitOn"
                [attr.aria-describedby]="describedBy('erVisitOn', 'hosp-dates-hint')"
                [attr.aria-invalid]="!!error('erVisitOn')"
              />
              @if (error('erVisitOn'); as m) {
                <p class="ds-error" id="hosp-err-erVisitOn">{{ m }}</p>
              }
            </div>
            <div class="ds-field">
              <label for="hosp-admitted">Admission date</label>
              <input
                id="hosp-admitted"
                name="admittedOn"
                type="date"
                [max]="today"
                [(ngModel)]="draft.admittedOn"
                [attr.aria-describedby]="describedBy('admittedOn', 'hosp-dates-hint')"
                [attr.aria-invalid]="!!error('admittedOn')"
              />
              @if (error('admittedOn'); as m) {
                <p class="ds-error" id="hosp-err-admittedOn">{{ m }}</p>
              }
            </div>
            <div class="ds-field">
              <label for="hosp-name">Hospital name <span class="ds-req">(required)</span></label>
              <input
                id="hosp-name"
                name="hospitalName"
                maxlength="200"
                [(ngModel)]="draft.hospitalName"
                [attr.aria-describedby]="describedBy('hospitalName')"
                [attr.aria-invalid]="!!error('hospitalName')"
              />
              @if (error('hospitalName'); as m) {
                <p class="ds-error" id="hosp-err-hospitalName">{{ m }}</p>
              }
            </div>
            <div class="ds-field">
              <label for="hosp-type">Type of hospitalization <span class="ds-req">(required)</span></label>
              <select
                id="hosp-type"
                name="hospitalizationType"
                [(ngModel)]="draft.hospitalizationType"
                [attr.aria-describedby]="describedBy('hospitalizationType')"
                [attr.aria-invalid]="!!error('hospitalizationType')"
              >
                <option value="">Choose…</option>
                @for (o of codes.options('hospitalization-type'); track o.key) {
                  <option [value]="o.key">{{ o.label }}</option>
                }
              </select>
              @if (error('hospitalizationType'); as m) {
                <p class="ds-error" id="hosp-err-hospitalizationType">{{ m }}</p>
              }
            </div>
            <div class="ds-field">
              <label for="hosp-reason">Reason for hospitalization</label>
              <select
                id="hosp-reason"
                name="reason"
                [(ngModel)]="draft.reason"
                [attr.aria-describedby]="describedBy('reason')"
              >
                <option value="">Choose…</option>
                @for (o of codes.options('hospitalization-reason'); track o.key) {
                  <option [value]="o.key">{{ o.label }}</option>
                }
              </select>
              @if (error('reason'); as m) {
                <p class="ds-error" id="hosp-err-reason">{{ m }}</p>
              }
            </div>
            <div class="ds-field">
              <label for="hosp-discharged">Discharge date</label>
              <input
                id="hosp-discharged"
                name="dischargedOn"
                type="date"
                [max]="today"
                [(ngModel)]="draft.dischargedOn"
                [attr.aria-describedby]="describedBy('dischargedOn', 'hosp-discharge-hint')"
                [attr.aria-invalid]="!!error('dischargedOn')"
              />
              <p class="ds-hint" id="hosp-discharge-hint">
                Leave empty while the child is still in hospital.
              </p>
              @if (error('dischargedOn'); as m) {
                <p class="ds-error" id="hosp-err-dischargedOn">{{ m }}</p>
              }
            </div>
          </div>
        </fieldset>
        <fieldset class="ds-form-group" data-fg="off">
          <legend><ds-icon name="schedule" [size]="20" />Overstay</legend>
          <fieldset class="choice" [attr.aria-describedby]="describedBy('overstay')">
            <legend>Overstay <span class="ds-req">(required)</span></legend>
            <label class="ds-check"
              ><input type="radio" name="overstay" value="yes" [(ngModel)]="draft.overstay" /> Yes</label
            >
            <label class="ds-check"
              ><input type="radio" name="overstay" value="no" [(ngModel)]="draft.overstay" /> No</label
            >
            @if (error('overstay'); as m) {
              <p class="ds-error" id="hosp-err-overstay">{{ m }}</p>
            }
          </fieldset>
          @if (draft.overstay === 'yes') {
            <div class="grid">
              <div class="ds-field">
                <label for="hosp-overstay-start">Overstay start date</label>
                <input
                  id="hosp-overstay-start"
                  name="overstayStartOn"
                  type="date"
                  [max]="today"
                  [(ngModel)]="draft.overstayStartOn"
                  [attr.aria-describedby]="describedBy('overstayStartOn')"
                />
                @if (error('overstayStartOn'); as m) {
                  <p class="ds-error" id="hosp-err-overstayStartOn">{{ m }}</p>
                }
              </div>
              <div class="ds-field">
                <label for="hosp-overstay-reason">Reason for overstay</label>
                <select
                  id="hosp-overstay-reason"
                  name="overstayReason"
                  [(ngModel)]="draft.overstayReason"
                  [attr.aria-describedby]="describedBy('overstayReason')"
                >
                  <option value="">Choose…</option>
                  @for (o of codes.options('overstay-reason'); track o.key) {
                    <option [value]="o.key">{{ o.label }}</option>
                  }
                </select>
                @if (error('overstayReason'); as m) {
                  <p class="ds-error" id="hosp-err-overstayReason">{{ m }}</p>
                }
              </div>
            </div>
          }
        </fieldset>
        <div class="row">
          <button type="submit" class="ds-btn primary" [disabled]="busy()">
            <ds-icon name="check" [size]="18" /> Save hospitalization
          </button>
          <button type="button" class="ds-btn" (click)="cancelled.emit()">Cancel</button>
        </div>
      </fieldset>
    </form>
  `,
  styles: `
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 14rem), 1fr));
      gap: var(--density-gap, 0.75rem) 1rem;
    }
    .choice {
      border: 0;
      padding: 0;
      margin: 0.75rem 0;
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1.25rem;
    }
    .choice legend {
      font-weight: 600;
      margin-bottom: 0.25rem;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-top: 0.75rem;
    }
  `,
})
export class HospitalizationFormComponent {
  private readonly api = inject(CcwisApi);
  private readonly injector = inject(Injector);
  protected readonly codes = inject(CodeLabels);
  readonly personId = input.required<string>();
  readonly saved = output<string>();
  readonly cancelled = output<void>();

  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  private readonly summary = viewChild<ElementRef<HTMLElement>>('summary');
  protected readonly today = agencyToday();
  protected draft: Record<Field, string> = {
    erVisitOn: '',
    admittedOn: '',
    hospitalName: '',
    hospitalizationType: '',
    reason: '',
    overstay: '',
    overstayStartOn: '',
    overstayReason: '',
    dischargedOn: '',
  };

  /** The message for one field, from the last refusal (the browser's or the server's). */
  protected error(field: Field): string | null {
    const p = this.problem();
    return p?.details.find((d) => d.field === field || d.field === PREFIX + field)?.message ?? null;
  }

  protected describedBy(field: Field, hint?: string): string | null {
    const ids = [hint, this.error(field) ? `hosp-err-${field}` : null].filter(Boolean);
    return ids.length ? ids.join(' ') : null;
  }

  protected async save(): Promise<void> {
    const missing = this.missing();
    if (missing.length)
      return this.refuse({
        status: 422,
        message: 'Check the hospitalization.',
        details: missing,
        reference: '',
      });
    this.busy.set(true);
    this.problem.set(null);
    try {
      await this.api.addHospitalization(this.personId(), this.body());
      this.saved.emit('Hospitalization saved.');
    } catch (err) {
      this.refuse(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }

  private refuse(p: ApiProblem): void {
    this.problem.set(p);
    afterNextRender(() => this.summary()?.nativeElement.focus(), { injector: this.injector });
  }

  private missing(): { field: string; code: string; message: string }[] {
    const d = this.draft;
    return [
      !d.erVisitOn && !d.admittedOn
        ? {
            field: 'admittedOn',
            code: 'REQUIRED',
            message: 'Enter the ER visit date, the admission date or both.',
          }
        : null,
      !d.hospitalName.trim()
        ? { field: 'hospitalName', code: 'REQUIRED', message: 'Enter the hospital name.' }
        : null,
      !d.hospitalizationType
        ? { field: 'hospitalizationType', code: 'REQUIRED', message: 'Choose the type of hospitalization.' }
        : null,
      !d.overstay
        ? { field: 'overstay', code: 'REQUIRED', message: 'Choose whether it is an overstay.' }
        : null,
    ].filter((e): e is { field: string; code: string; message: string } => e !== null);
  }

  private body(): HospitalizationDetails {
    const d = this.draft;
    const opt = (v: string) => (v.trim() ? v.trim() : undefined);
    const overstay = d.overstay === 'yes' ? 'yes' : 'no';
    const out: Record<string, string | undefined> = {
      erVisitOn: opt(d.erVisitOn),
      admittedOn: opt(d.admittedOn),
      hospitalName: d.hospitalName.trim(),
      hospitalizationType: opt(d.hospitalizationType),
      reason: opt(d.reason),
      overstay,
      dischargedOn: opt(d.dischargedOn),
      ...(overstay === 'yes'
        ? { overstayStartOn: opt(d.overstayStartOn), overstayReason: opt(d.overstayReason) }
        : {}),
    };
    return Object.fromEntries(
      Object.entries(out).filter(([, v]) => v !== undefined),
    ) as unknown as HospitalizationDetails;
  }
}
