import {
  ChangeDetectionStrategy,
  Component,
  effect,
  type ElementRef,
  Injectable,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { IconComponent } from './icon.component';

/** What a confirmation asks. `tone: 'danger'` draws the confirm button as a destructive action. */
export interface ConfirmRequest {
  readonly title: string;
  readonly message: string;
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  readonly tone?: 'danger' | 'primary';
  /** A design-system icon name shown beside the title (default `warning`). */
  readonly icon?: string;
}

/** The app-wide "unsaved changes" wording: one dialog for every way of leaving a page. */
export const UNSAVED_CHANGES: ConfirmRequest = {
  title: 'Unsaved changes',
  message: 'You have unsaved changes on this page. If you leave now, your changes will be lost.',
  confirmLabel: 'Leave without saving',
  cancelLabel: 'Stay on page',
  tone: 'danger',
  icon: 'warning',
};

/**
 * 2026-11-18: one confirmation dialog for the whole app, in place of the browser's `window.confirm`.
 * Anything (a route guard, a page) asks with `ask()` and gets a promise: true to go on, false to
 * stay. `ds-confirm-host`, placed once in the app shell, draws it.
 *
 * Only one question is open at a time: a request made while one is open (a second click, or the
 * browser's Back during the question) gets the open question's answer, so one navigation attempt
 * never stacks two dialogs.
 */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  private seq = 0;
  private pending: Promise<boolean> | null = null;
  private settle: ((ok: boolean) => void) | null = null;
  /** The open question (null when none), read by `ds-confirm-host`. */
  readonly request = signal<(ConfirmRequest & { readonly id: number }) | null>(null);

  ask(request: ConfirmRequest): Promise<boolean> {
    if (this.pending) return this.pending;
    this.pending = new Promise<boolean>((resolve) => {
      this.settle = resolve;
    });
    this.request.set({ ...request, id: ++this.seq });
    return this.pending;
  }

  /** The unsaved-changes question: true when the worker chose Leave without saving. */
  unsavedChanges(): Promise<boolean> {
    return this.ask(UNSAVED_CHANGES);
  }

  /** Called by the host with the worker's answer. */
  answer(ok: boolean): void {
    const settle = this.settle;
    this.pending = null;
    this.settle = null;
    this.request.set(null);
    settle?.(ok);
  }
}

/**
 * The shell's single confirmation dialog. A native modal `<dialog>`: it keeps focus inside, makes
 * the page behind inert and returns focus to where it was when it closes. It opens on the safe
 * choice (the cancel button); Esc is the same as that choice. `role="alertdialog"` with the
 * message as its description, so screen readers announce the question as it opens.
 */
@Component({
  selector: 'ds-confirm-host',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialog
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="ds-confirm-host-h"
      aria-describedby="ds-confirm-host-m"
      [class.danger]="(req()?.tone ?? 'danger') === 'danger'"
      (cancel)="escape($event)"
    >
      @if (req(); as r) {
        <div class="head">
          <span class="icon" aria-hidden="true"><ds-icon [name]="r.icon ?? 'warning'" [size]="24" /></span>
          <h2 id="ds-confirm-host-h">{{ r.title }}</h2>
        </div>
        <p id="ds-confirm-host-m" class="message">{{ r.message }}</p>
        <div class="actions">
          <button #stay type="button" class="ds-btn" (click)="answer(false)">{{ r.cancelLabel }}</button>
          <button
            type="button"
            class="ds-btn primary"
            [class.danger]="(r.tone ?? 'danger') === 'danger'"
            (click)="answer(true)"
          >
            {{ r.confirmLabel }}
          </button>
        </div>
      }
    </dialog>
  `,
  styles: `
    dialog {
      box-sizing: border-box;
      width: min(100% - 2rem, 28rem);
      max-width: calc(100vw - 2rem);
      max-height: min(85vh, 40rem);
      overflow: auto;
      margin: auto;
      border: 1px solid var(--line, var(--border));
      border-top: 4px solid var(--primary);
      border-radius: var(--radius-card, 8px);
      background: var(--surface, var(--bg));
      color: var(--text);
      padding: var(--space-5, 1.5rem) var(--space-5, 1.5rem) var(--space-4, 1rem);
      box-shadow: var(--elev-3);
    }
    dialog.danger {
      border-top-color: var(--warning);
    }
    dialog::backdrop {
      background: rgb(15 23 42 / 0.36);
    }
    dialog[open] {
      animation: ds-confirm-in 140ms ease-out;
    }
    @keyframes ds-confirm-in {
      from {
        opacity: 0;
        transform: translateY(6px) scale(0.98);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      dialog[open] {
        animation: none;
      }
    }
    .head {
      display: flex;
      align-items: center;
      gap: var(--space-3, 0.75rem);
      margin-bottom: var(--space-2, 0.5rem);
    }
    .icon {
      flex: none;
      display: inline-grid;
      place-items: center;
      width: 2.5rem;
      height: 2.5rem;
      border-radius: 50%;
      background: var(--warning-subtle);
      color: var(--warning-ink, var(--text));
    }
    h2 {
      margin: 0;
      font-size: var(--text-lg, 1.25rem);
      font-weight: 700;
      line-height: 1.3;
    }
    .message {
      margin: 0;
      padding-left: calc(2.5rem + var(--space-3, 0.75rem));
      line-height: 1.55;
      color: var(--text-secondary, var(--text));
      overflow-wrap: anywhere;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: var(--space-2, 0.5rem);
      margin-top: var(--space-5, 1.5rem);
    }
    @media (max-width: 30rem) {
      .message {
        padding-left: 0;
      }
      .actions {
        flex-direction: column-reverse;
      }
      .actions .ds-btn {
        width: 100%;
      }
    }
  `,
})
export class ConfirmHostComponent {
  private readonly confirm = inject(ConfirmService);
  protected readonly req = this.confirm.request;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly stay = viewChild<ElementRef<HTMLButtonElement>>('stay');

  constructor() {
    effect(() => {
      const el = this.dialog().nativeElement;
      if (this.req()) {
        if (!el.open) el.showModal();
        // The safe choice first: Enter or Space on arrival keeps the worker's changes.
        setTimeout(() => this.stay()?.nativeElement.focus());
      } else if (el.open) {
        el.close();
      }
    });
  }

  protected answer(ok: boolean): void {
    this.confirm.answer(ok);
  }

  /** Esc: the dialog closes through the service, as Stay on page. */
  protected escape(e: Event): void {
    e.preventDefault();
    this.confirm.answer(false);
  }
}
