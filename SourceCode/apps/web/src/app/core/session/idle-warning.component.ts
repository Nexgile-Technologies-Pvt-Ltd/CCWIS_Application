import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { UiSettings } from '../ui-settings.service';

const ACTIVITY = ['mousedown', 'keydown', 'touchstart', 'scroll', 'wheel'] as const;

/**
 * Increment 126 (CJAMS session timeout warning): after a period without activity the user is warned
 * that the session will end, with a countdown, and can stay signed in; with no answer they are signed
 * out. The minutes are configuration (`ui.layout` idle-minutes and idle-warning-minutes).
 */
@Component({
  selector: 'ccwis-idle-warning',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dlg class="idle" aria-labelledby="idle-h" aria-describedby="idle-d" (cancel)="stay($event)">
      <h2 id="idle-h">Your session is about to end</h2>
      <p id="idle-d" aria-live="polite">
        You have not used the system for a while. For your security you will be signed out in
        <strong>{{ remaining() }}</strong
        >. Unsaved changes will be lost.
      </p>
      <div class="actions">
        <button type="button" class="ds-btn primary" (click)="stay()">Stay signed in</button>
        <button type="button" class="ds-btn" (click)="signOut.emit()">Sign out now</button>
      </div>
    </dialog>
  `,
  styles: `
    .idle {
      max-width: 28rem;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 1.25rem;
      background: var(--bg);
      color: var(--text);
    }
    .idle::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    .actions {
      display: flex;
      gap: 0.75rem;
      flex-wrap: wrap;
    }
  `,
})
export class IdleWarningComponent {
  private readonly ui = inject(UiSettings);
  readonly signOut = output<void>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  private lastActive = Date.now();
  protected readonly now = signal(Date.now());
  private readonly warnAt = computed(() => (this.ui.idleMinutes() - this.ui.idleWarningMinutes()) * 60_000);
  private readonly endAt = computed(() => this.ui.idleMinutes() * 60_000);
  protected readonly remaining = computed(() => {
    const left = Math.max(0, this.endAt() - (this.now() - this.lastActive));
    const m = Math.floor(left / 60_000);
    const s = Math.floor((left % 60_000) / 1000);
    return m ? `${m} min ${s} s` : `${s} s`;
  });

  constructor() {
    void this.ui.load();
    const mark = () => {
      if (!this.dialog().nativeElement.open) this.lastActive = Date.now();
    };
    for (const e of ACTIVITY) document.addEventListener(e, mark, { passive: true, capture: true });
    const tick = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(tick);
      for (const e of ACTIVITY) document.removeEventListener(e, mark, { capture: true });
    });
    effect(() => {
      const idle = this.now() - this.lastActive;
      const dlg = this.dialog().nativeElement;
      if (idle >= this.endAt()) {
        if (dlg.open) dlg.close();
        this.lastActive = Date.now();
        this.signOut.emit();
      } else if (idle >= this.warnAt() && !dlg.open) {
        dlg.showModal();
      }
    });
  }

  protected stay(event?: Event): void {
    event?.preventDefault();
    this.lastActive = Date.now();
    this.now.set(Date.now());
    this.dialog().nativeElement.close();
  }
}
