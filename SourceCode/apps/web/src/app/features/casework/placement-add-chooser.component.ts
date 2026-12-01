import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

export type AddChoice = 'living-arrangement' | 'placement';

/**
 * Increment 228 (OOH-D-21, OOH-26; spec part B, B6): + Add on the Placement tab opens this chooser,
 * "Create a Living Arrangement for the child/children" or "Create a Placement for the child/children".
 * A placement needs an approved removal, so that choice is off (with the reason) unless every ticked
 * child is in care. A native modal dialog; Cancel or Escape returns focus to + Add.
 */
@Component({
  selector: 'ccwis-placement-add-chooser',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog [attr.aria-labelledby]="id + '-h'" (cancel)="cancel()">
      <h2 [id]="id + '-h'">Add for {{ names() }}</h2>
      <fieldset class="choice">
        <legend>What do you want to create?</legend>
        <label class="ds-check">
          <input type="radio" [name]="id" value="living-arrangement" [(ngModel)]="choice" />
          Create a Living Arrangement for the child/children
        </label>
        <label class="ds-check">
          <input
            type="radio"
            [name]="id"
            value="placement"
            [(ngModel)]="choice"
            [disabled]="!placementAllowed()"
            [attr.aria-describedby]="placementAllowed() ? null : id + '-why'"
          />
          Create a Placement for the child/children
        </label>
        @if (!placementAllowed()) {
          <p class="ds-hint" [id]="id + '-why'">
            A placement needs an approved removal. Every child you ticked must have one.
          </p>
        }
      </fieldset>
      <div class="actions">
        <button type="button" class="ds-btn primary" [disabled]="!choice()" (click)="go()">Continue</button>
        <button type="button" class="ds-btn" (click)="cancel(true)">Cancel</button>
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
    .choice {
      border: 0;
      padding: 0;
      margin: 0;
      display: grid;
      gap: 0.4rem;
    }
    .choice legend {
      font-weight: 700;
      padding: 0;
      margin-bottom: 0.3rem;
    }
    .choice .ds-check {
      min-height: 2.75rem;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-top: 1rem;
    }
  `,
})
export class PlacementAddChooserComponent {
  private static next = 0;
  /** The ticked children's names, for the heading. */
  readonly names = input('the children');
  readonly placementAllowed = input(false);
  readonly chosen = output<AddChoice>();

  protected readonly id = `pac-${PlacementAddChooserComponent.next++}`;
  protected readonly choice = signal<AddChoice | ''>('');
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private opener: HTMLElement | null = null;

  open(opener?: HTMLElement | null): void {
    this.opener = opener ?? (document.activeElement as HTMLElement | null);
    this.choice.set(this.placementAllowed() ? '' : 'living-arrangement');
    this.dialog().nativeElement.showModal();
  }

  protected go(): void {
    const c = this.choice();
    this.dialog().nativeElement.close();
    this.opener = null;
    if (c) this.chosen.emit(c);
  }

  protected cancel(close = false): void {
    if (close) this.dialog().nativeElement.close();
    const o = this.opener;
    this.opener = null;
    if (o?.isConnected) o.focus();
  }
}
