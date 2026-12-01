import { ChangeDetectionStrategy, Component, type ElementRef, output, viewChild } from '@angular/core';
import { IconComponent } from '@ccwis/design/angular';

/** The worker's answer to the TPR placement alert: Yes stays, No goes to placement, Skip defers. */
export type PlacementAnswer = 'yes' | 'no' | 'skip';

/**
 * Increment 280 (ADP1-34): the "TPR placement alert" after a TPR is recorded on the TPR stop when the
 * child's current placement is not a pre-adoptive home: "Is the child in a pre-adoptive home?" with
 * Skip, Yes and No. No takes the worker to the placement page to change or identify the placement as
 * a Pre-Finalized Adoptive Home. A native modal dialog; Esc is Skip.
 */
@Component({
  selector: 'ccwis-adoption-placement-alert',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog aria-labelledby="pa-h" aria-describedby="pa-q pa-t" (cancel)="answer('skip', $event)">
      <h2 id="pa-h"><ds-icon name="warning" [size]="22" /> TPR placement alert</h2>
      <p id="pa-q" class="q">Is the child in a pre-adoptive home?</p>
      <p id="pa-t">
        By selecting "No" you will be taken to the placement page to change or identify a placement as
        <strong>Pre-Finalized Adoptive Home</strong>.
      </p>
      <div class="actions">
        <button type="button" class="ds-btn" (click)="answer('skip')">Skip</button>
        <button type="button" class="ds-btn" (click)="answer('no')">No</button>
        <button type="button" class="ds-btn primary" (click)="answer('yes')">Yes</button>
      </div>
    </dialog>
  `,
  styles: `
    dialog {
      border: 1px solid var(--border);
      border-radius: var(--radius, 8px);
      background: var(--bg);
      color: var(--text);
      padding: 1.25rem;
      width: min(34rem, calc(100vw - 2rem));
    }
    dialog::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    h2 {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin-top: 0;
      font-size: 1.25rem;
    }
    .q {
      font-weight: 600;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      justify-content: flex-end;
      margin-top: 1rem;
    }
  `,
})
export class AdoptionPlacementAlertComponent {
  readonly answered = output<PlacementAnswer>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  open(): void {
    const d = this.dialog().nativeElement;
    if (!d.open) d.showModal();
  }

  protected answer(a: PlacementAnswer, event?: Event): void {
    event?.preventDefault();
    const d = this.dialog().nativeElement;
    if (d.open) d.close();
    this.answered.emit(a);
  }
}
