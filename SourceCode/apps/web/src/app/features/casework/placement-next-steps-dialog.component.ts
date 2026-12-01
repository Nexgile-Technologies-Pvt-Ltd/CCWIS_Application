import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  output,
  signal,
  viewChild,
} from '@angular/core';

/**
 * Increment 228 (spec part B, B6 "Success dialog: next steps"): after a placement is sent for
 * approval, a dialog lists the next steps (code table `placement-reminder`, the agency's list) with
 * OK. The right rail (244) shows the same steps. OK or Escape closes it and reports `done`.
 */
@Component({
  selector: 'ccwis-placement-next-steps-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialog
      [attr.aria-labelledby]="id + '-h'"
      [attr.aria-describedby]="id + '-m'"
      (cancel)="ok(false)"
    >
      <h2 [id]="id + '-h'">Placement added successfully</h2>
      <p [id]="id + '-m'">{{ message() }}</p>
      @if (steps().length) {
        <h3 class="h3">Next steps</h3>
        <ul>
          @for (s of steps(); track s) {
            <li>{{ s }}</li>
          }
        </ul>
      }
      <div class="actions">
        <button type="button" class="ds-btn primary" (click)="ok(true)">OK</button>
      </div>
    </dialog>
  `,
  styles: `
    dialog {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg);
      color: var(--text);
      padding: 1.25rem;
      max-width: min(32rem, calc(100vw - 2rem));
    }
    dialog::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    h2 {
      margin-top: 0;
      font-size: 1.25rem;
    }
    .h3 {
      font-size: 1rem;
      margin: 0.75rem 0 0.25rem;
    }
    .actions {
      margin-top: 1rem;
    }
  `,
})
export class PlacementNextStepsDialogComponent {
  private static next = 0;
  /** Closed: the message to confirm on the page. */
  readonly done = output<string>();

  protected readonly id = `pns-${PlacementNextStepsDialogComponent.next++}`;
  protected readonly message = signal('');
  protected readonly steps = signal<readonly string[]>([]);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  open(message: string, steps: readonly string[]): void {
    this.message.set(message);
    this.steps.set(steps);
    this.dialog().nativeElement.showModal();
  }

  protected ok(close: boolean): void {
    if (close) this.dialog().nativeElement.close();
    this.done.emit(this.message());
  }
}
