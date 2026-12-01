import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { IconComponent } from '@ccwis/design/angular';
import { type ChecklistItem, checklistPasses } from './removal-workspace';

export interface ChecklistChild {
  readonly removalId: string;
  readonly name: string;
  readonly items: readonly ChecklistItem[];
}

/**
 * Increment 228 (OOH-23, OOH-D-9; spec part B, B4): the blocking "Removal Start Date Checklist"
 * pop-up on Send for approval. A tick or a cross per item, in words as well, and OK. When every
 * child's items are met, OK sends; otherwise OK only closes and nothing is sent. A native modal
 * dialog: focus stays inside, Escape closes it, and focus returns to the button that opened it.
 */
@Component({
  selector: 'ccwis-removal-checklist-dialog',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialog
      [attr.aria-labelledby]="id + '-h'"
      [attr.aria-describedby]="id + '-r'"
      (cancel)="cancelled()"
    >
      <h2 [id]="id + '-h'">Removal Start Date Checklist</h2>
      @for (c of children(); track c.removalId) {
        @if (children().length > 1) {
          <h3 class="child">{{ c.name }}</h3>
        }
        <ul class="items" [attr.aria-label]="'Checklist for ' + c.name">
          @for (i of c.items; track i.key) {
            <li [class.met]="i.met" [class.unmet]="!i.met">
              <ds-icon [name]="i.met ? 'check_circle' : 'cancel'" [size]="22" />
              <span>
                <span class="sr-only">{{
                  i.met ? 'Done: ' : i.advisory ? 'Not done (advice only): ' : 'Not done: '
                }}</span>
                <span class="label">{{ i.label }}</span>
                @if (!i.met && i.detail) {
                  <span class="detail">{{ i.detail }}</span>
                }
              </span>
            </li>
          }
        </ul>
      }
      <p [id]="id + '-r'" class="result">
        @if (passes()) {
          Every item is complete. Choose OK to send
          {{ children().length > 1 ? 'the removals' : 'the removal' }} to your supervisor for approval.
        } @else {
          All unchecked items must be completed before the removal can be sent for approval. Nothing has been
          sent.
        }
      </p>
      <div class="actions">
        <button type="button" class="ds-btn primary" (click)="ok()">OK</button>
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
      max-width: min(34rem, calc(100vw - 2rem));
    }
    dialog::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    h2 {
      margin-top: 0;
      font-size: 1.25rem;
    }
    .child {
      font-size: 1rem;
      margin: 0.75rem 0 0.25rem;
    }
    .items {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 0.4rem;
    }
    .items li {
      display: flex;
      gap: 0.5rem;
      align-items: flex-start;
    }
    .met ds-icon {
      color: var(--success);
    }
    .unmet ds-icon {
      color: var(--error);
    }
    .unmet .label {
      font-weight: 700;
    }
    .detail {
      display: block;
      font-size: 0.9rem;
    }
    .result {
      margin: 1rem 0 0;
    }
    .actions {
      margin-top: 1rem;
    }
  `,
})
export class RemovalChecklistDialogComponent {
  private static next = 0;
  /** OK with every item met: send these removals. */
  readonly send = output<readonly string[]>();
  /** Closed without sending (an item is not met, or Escape). */
  readonly dismissed = output<void>();

  protected readonly id = `rcd-${RemovalChecklistDialogComponent.next++}`;
  protected readonly children = signal<readonly ChecklistChild[]>([]);
  protected readonly passes = computed(() => this.children().every((c) => checklistPasses(c.items)));
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private opener: HTMLElement | null = null;

  open(children: readonly ChecklistChild[], opener?: HTMLElement | null): void {
    this.opener = opener ?? (document.activeElement as HTMLElement | null);
    this.children.set(children);
    this.dialog().nativeElement.showModal();
  }

  /** Emits directly, not on the close event (not delivered in every browser; see ds-confirm-dialog). */
  protected ok(): void {
    const ids = this.children().map((c) => c.removalId);
    const send = this.passes();
    this.dialog().nativeElement.close();
    this.restoreFocus();
    if (send) this.send.emit(ids);
    else this.dismissed.emit();
  }

  /** Escape: nothing is sent. */
  protected cancelled(): void {
    this.restoreFocus();
    this.dismissed.emit();
  }

  /** Focus goes back to the button that opened the pop-up (WCAG 2.4.3). */
  private restoreFocus(): void {
    const o = this.opener;
    this.opener = null;
    if (o?.isConnected) o.focus();
  }
}
