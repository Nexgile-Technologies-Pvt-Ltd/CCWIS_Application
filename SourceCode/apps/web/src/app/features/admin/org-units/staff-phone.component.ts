import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { StaffMember } from './org-units.api';

/**
 * The rule of `PHONE_PATTERN` / `PHONE_EXTENSION_PATTERN` in `@ccwis/contracts` (the forms engine's
 * phone field rule; the API and the database check the same). Repeated here so the web bundle does
 * not take in the contracts package's zod schemas for two expressions.
 */
const PHONE_PATTERN = /^\+?[0-9 ().-]{7,20}$/;
const PHONE_EXTENSION_PATTERN = /^[0-9]{1,8}$/;
const phoneLine = (phone: string | null, ext: string | null) =>
  phone ? (ext ? `${phone} ext. ${ext}` : phone) : null;

export interface StaffPhoneChange {
  readonly phone: string | null;
  readonly phoneExtension: string | null;
}

/**
 * Increment 222 (product owner Q12, 2026-11-04): a user's optional work phone and extension, one
 * staff row's cell. Shows the phone; "Edit phone" opens a small form checked with the same rule as
 * the API and the database (`PHONE_PATTERN`); an empty phone clears it. Assessments pre-fill it.
 */
@Component({
  selector: 'ccwis-staff-phone',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (editing()) {
      <form class="phone" (ngSubmit)="submit()" novalidate>
        <label [for]="'ph-' + member().id" class="sr-only">Work phone for {{ member().displayName }}</label>
        <input
          [id]="'ph-' + member().id"
          name="phone"
          type="tel"
          autocomplete="off"
          maxlength="20"
          placeholder="555-555-0101"
          [(ngModel)]="phone"
          [attr.aria-invalid]="phoneError() ? true : null"
          [attr.aria-describedby]="phoneError() ? 'ph-err-' + member().id : null"
        />
        <label [for]="'ext-' + member().id">Ext.</label>
        <input
          [id]="'ext-' + member().id"
          class="ext"
          name="extension"
          inputmode="numeric"
          autocomplete="off"
          maxlength="8"
          [(ngModel)]="extension"
          [attr.aria-invalid]="extError() ? true : null"
          [attr.aria-describedby]="extError() ? 'ext-err-' + member().id : null"
        />
        <button type="submit" class="ds-btn small primary" [disabled]="busy()">
          Save phone<span class="sr-only"> for {{ member().displayName }}</span>
        </button>
        <button type="button" class="ds-btn small" (click)="editing.set(false)">Cancel</button>
        @if (phoneError()) {
          <p class="ds-error" role="alert" [id]="'ph-err-' + member().id">{{ phoneError() }}</p>
        }
        @if (extError()) {
          <p class="ds-error" role="alert" [id]="'ext-err-' + member().id">{{ extError() }}</p>
        }
      </form>
    } @else {
      <span>{{ line() || 'Not set' }}</span>
      <button type="button" class="ds-btn small" [disabled]="busy()" (click)="start()">
        Edit phone<span class="sr-only"> for {{ member().displayName }}</span>
      </button>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }
    .phone {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }
    .phone input {
      width: 10rem;
    }
    .phone input.ext {
      width: 5rem;
    }
    .phone p {
      flex-basis: 100%;
      margin: 0;
    }
  `,
})
export class StaffPhoneComponent {
  readonly member = input.required<StaffMember>();
  readonly busy = input(false);
  readonly save = output<StaffPhoneChange>();
  protected readonly editing = signal(false);
  protected readonly phoneError = signal('');
  protected readonly extError = signal('');
  protected phone = '';
  protected extension = '';

  protected line = () => phoneLine(this.member().phone ?? null, this.member().phoneExtension ?? null);

  protected start(): void {
    this.phone = this.member().phone ?? '';
    this.extension = this.member().phoneExtension ?? '';
    this.phoneError.set('');
    this.extError.set('');
    this.editing.set(true);
  }

  protected submit(): void {
    const phone = this.phone.trim();
    const ext = this.extension.trim();
    this.phoneError.set(
      phone && !PHONE_PATTERN.test(phone) ? 'Enter a phone number, e.g. 555-555-0101.' : '',
    );
    this.extError.set(
      ext && !PHONE_EXTENSION_PATTERN.test(ext)
        ? 'An extension is up to 8 digits.'
        : ext && !phone
          ? 'An extension needs a phone number.'
          : '',
    );
    if (this.phoneError() || this.extError()) return;
    this.save.emit({ phone: phone || null, phoneExtension: ext || null });
    this.editing.set(false);
  }
}
