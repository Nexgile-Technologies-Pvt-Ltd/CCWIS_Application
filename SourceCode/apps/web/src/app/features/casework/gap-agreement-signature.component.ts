import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { shortDateTime, SignaturePadComponent } from '@ccwis/design/angular';
import type { AgreementSignature, AgreementSignatureInput } from '../../core/api/subsidy-agreement-types';

/**
 * Increment 274 (GAP1-33, GAP1-35, GAP1-36; D-1 native e-signature typed or drawn; defect D2): one
 * signer's signature on the guardianship agreement. The signer draws on the pad or types the full
 * name; the message under it ("Please add a signature.") goes as soon as the signature changes. A
 * read-only signature shows the saved drawing or name (D4: the supervisor sees every saved value).
 */
@Component({
  selector: 'ccwis-gap-agreement-signature',
  imports: [FormsModule, SignaturePadComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="sig" role="group" [attr.aria-labelledby]="id + '-l'">
      <p class="label" [id]="id + '-l'">
        {{ label() }}
        @if (required()) {
          <span class="ds-req">(required)</span>
        }
      </p>
      @if (readOnly()) {
        @let v = value();
        @if (v?.dataUrl) {
          <img class="drawn" [src]="v!.dataUrl" [alt]="'Drawn ' + label().toLowerCase()" />
        } @else if (v?.typedName) {
          <p class="typed">{{ v!.typedName }}</p>
        } @else {
          <p class="ds-muted">Not signed</p>
        }
        @if (v?.capturedAt) {
          <p class="ds-muted small">
            {{ v!.method === 'typed' ? 'Typed' : 'Drawn' }} {{ when(v!.capturedAt) }}
          </p>
        }
      } @else {
        <div class="ds-radio-row" role="radiogroup" [attr.aria-label]="'How ' + label() + ' signs'">
          <label
            ><input
              type="radio"
              [name]="id + '-m'"
              value="drawn"
              [ngModel]="mode()"
              (ngModelChange)="setMode($event)"
            />
            Draw</label
          >
          <label
            ><input
              type="radio"
              [name]="id + '-m'"
              value="typed"
              [ngModel]="mode()"
              (ngModelChange)="setMode($event)"
            />
            Type the name</label
          >
        </div>
        @if (mode() === 'drawn') {
          <ds-signature-pad
            [label]="label() + ' drawing area'"
            [width]="360"
            [height]="110"
            [value]="value()?.dataUrl ?? null"
            (drawn)="draw($event)"
          />
        } @else {
          <div class="ds-field">
            <label [for]="id + '-t'">Full name, typed as the signature</label>
            <input
              [id]="id + '-t'"
              maxlength="200"
              autocomplete="off"
              [ngModel]="typed()"
              (ngModelChange)="type($event)"
              [attr.aria-invalid]="error() ? 'true' : null"
              [attr.aria-describedby]="error() ? id + '-e' : null"
            />
          </div>
        }
      }
      @if (error() && !readOnly()) {
        <p class="ds-error" [id]="id + '-e'" role="alert">{{ error() }}</p>
      }
    </div>
  `,
  styles: `
    .sig {
      display: grid;
      gap: var(--space-2);
    }
    .label {
      font-weight: 600;
      margin: 0;
    }
    .drawn {
      max-width: 100%;
      height: auto;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg);
    }
    .typed {
      font-style: italic;
      font-size: 1.25rem;
      margin: 0;
    }
    .small {
      font-size: 0.875rem;
      margin: 0;
    }
    .ds-radio-row {
      display: flex;
      gap: var(--space-4);
      flex-wrap: wrap;
    }
  `,
})
export class GapAgreementSignatureComponent {
  readonly label = input.required<string>();
  readonly required = input(false);
  readonly readOnly = input(false);
  readonly value = input<AgreementSignature | undefined>(undefined);
  readonly error = input<string | null>(null);
  /** The signature as it now is (null: cleared). The host clears this field's message (D2). */
  readonly changed = output<AgreementSignatureInput>();

  private static next = 0;
  protected readonly id = `gas-${GapAgreementSignatureComponent.next++}`;
  protected readonly when = shortDateTime;
  private readonly chosen = signal<'drawn' | 'typed' | null>(null);
  protected readonly mode = computed(
    () => this.chosen() ?? (this.value()?.method === 'typed' ? 'typed' : 'drawn'),
  );
  protected readonly typedText = signal<string | null>(null);
  protected readonly typed = computed(() => this.typedText() ?? this.value()?.typedName ?? '');

  protected setMode(m: 'drawn' | 'typed'): void {
    this.chosen.set(m);
  }

  protected draw(dataUrl: string | null): void {
    this.changed.emit(dataUrl ? { method: 'drawn', dataUrl } : null);
  }

  protected type(name: string): void {
    this.typedText.set(name);
    this.changed.emit(name.trim() ? { method: 'typed', typedName: name.trim() } : null);
  }
}
