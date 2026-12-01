import { ChangeDetectionStrategy, Component, type ElementRef, input, output, viewChild } from '@angular/core';

/**
 * The one confirmation pattern for binding actions: approve, submit, close, pay
 * (engineering-standard §5a). Uses the native modal <dialog>, which traps focus and closes on Esc.
 */
@Component({
  selector: 'ds-confirm-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog [attr.aria-labelledby]="headingId" (cancel)="cancelled.emit()">
      <h2 [id]="headingId">{{ heading() }}</h2>
      <div class="body"><ng-content /></div>
      <div class="actions">
        <button type="button" class="btn primary" (click)="confirm()">{{ confirmLabel() }}</button>
        <button type="button" class="btn outline" (click)="dismiss()">Cancel</button>
      </div>
    </dialog>
  `,
  styles: `
    dialog {
      box-sizing: border-box;
      width: min(100% - 2rem, 34rem);
      max-width: calc(100vw - 2rem);
      max-height: min(82vh, 48rem);
      overflow: auto;
      border: 1px solid var(--border);
      border-radius: var(--radius-card, 8px);
      background: var(--surface, var(--bg));
      color: var(--text);
      padding: clamp(1rem, 3vw, 1.5rem);
      box-shadow: var(--elev-3);
    }
    dialog::backdrop {
      background: rgb(0 0 0 / 0.52);
      backdrop-filter: blur(2px);
    }
    h2 {
      margin: 0 0 0.75rem;
      font-size: var(--text-lg, 1.25rem);
      line-height: 1.3;
    }
    .body {
      line-height: 1.55;
      overflow-wrap: anywhere;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 0.625rem;
      margin-top: 1.25rem;
      padding-top: 1rem;
      border-top: 1px solid var(--border);
    }
    .btn {
      /* The shared button system (refresh.css section 38): one height, radius, size and weight. */
      min-height: var(--control-h, 2.5rem);
      font: inherit;
      font-size: var(--text-sm);
      font-weight: 600;
      border-radius: var(--control-radius, var(--radius-sm, 4px));
      padding: 0.45rem 1rem;
      cursor: pointer;
    }
    .btn:focus-visible {
      outline: 3px solid var(--focus, var(--primary));
      outline-offset: 2px;
    }
    @media (max-width: 30rem) {
      .actions {
        flex-direction: column-reverse;
      }
      .actions .btn {
        width: 100%;
      }
    }
    .primary {
      background: var(--primary);
      color: var(--on-primary, var(--bg));
      border: 1px solid var(--primary);
    }
    .outline {
      background: var(--surface, var(--bg));
      color: var(--primary);
      border: 1px solid var(--primary);
    }
  `,
})
export class ConfirmDialogComponent {
  private static next = 0;
  readonly heading = input.required<string>();
  readonly confirmLabel = input<string>('Confirm');
  readonly confirmed = output<void>();
  readonly cancelled = output<void>();
  /**
   * Increment 249: a check before confirming (e.g. a required comment). When it returns false the
   * dialog stays open; the caller shows why and moves focus to the field.
   */
  readonly canConfirm = input<() => boolean>(() => true);
  protected readonly headingId = `ds-confirm-${ConfirmDialogComponent.next++}`;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  open(): void {
    this.dialog().nativeElement.showModal();
  }

  /** Emits directly rather than on the dialog close event, which is not delivered in every browser. */
  protected confirm(): void {
    if (!this.canConfirm()()) return;
    this.dialog().nativeElement.close();
    this.confirmed.emit();
  }

  protected dismiss(): void {
    this.dialog().nativeElement.close();
    this.cancelled.emit();
  }
}
