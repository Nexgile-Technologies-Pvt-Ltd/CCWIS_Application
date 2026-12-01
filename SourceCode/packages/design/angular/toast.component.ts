import { ChangeDetectionStrategy, Component, Injectable, inject, signal } from '@angular/core';

/**
 * UI refresh 2026-11: one notification service for the whole app. Field errors stay on the field
 * and form-wide errors in the form's banner; everything else (saved, could not save, offline,
 * session ending) is a toast. Success closes by itself; errors stay until dismissed and carry the
 * support reference with a copy button. Announced through one live region (errors assertively).
 */
export type ToastKind = 'success' | 'error' | 'warning' | 'info';

export interface Toast {
  readonly id: number;
  readonly kind: ToastKind;
  readonly title: string;
  readonly body?: string;
  readonly reference?: string;
}

export interface ToastInput {
  readonly title: string;
  readonly body?: string;
  readonly reference?: string;
  /** Milliseconds before it closes by itself; 0 keeps it until dismissed. Default: 5 s for success and info, sticky otherwise. */
  readonly timeout?: number;
}

const MAX_VISIBLE = 4;

@Injectable({ providedIn: 'root' })
export class ToastService {
  private seq = 0;
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();
  readonly toasts = signal<readonly Toast[]>([]);

  success(t: ToastInput | string): number {
    return this.show('success', t);
  }
  error(t: ToastInput | string): number {
    return this.show('error', t);
  }
  warning(t: ToastInput | string): number {
    return this.show('warning', t);
  }
  info(t: ToastInput | string): number {
    return this.show('info', t);
  }

  show(kind: ToastKind, input: ToastInput | string): number {
    const t: ToastInput = typeof input === 'string' ? { title: input } : input;
    // The same message twice in a row (two failing calls) is shown once.
    const dup = this.toasts().find((x) => x.kind === kind && x.title === t.title && x.body === t.body);
    if (dup) return dup.id;
    const id = ++this.seq;
    const toast: Toast = { id, kind, title: t.title, body: t.body, reference: t.reference };
    this.toasts.update((list) => [toast, ...list].slice(0, MAX_VISIBLE));
    const timeout = t.timeout ?? (kind === 'success' || kind === 'info' ? 5000 : 0);
    if (timeout > 0)
      this.timers.set(
        id,
        setTimeout(() => this.dismiss(id), timeout),
      );
    return id;
  }

  dismiss(id: number): void {
    const timer = this.timers.get(id);
    if (timer) clearTimeout(timer);
    this.timers.delete(id);
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }
}

@Component({
  selector: 'ds-toast-host',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="polite sr-only" aria-live="polite" aria-atomic="false">
      @for (t of polite(); track t.id) {
        <p>{{ t.title }}{{ t.body ? ': ' + t.body : '' }}</p>
      }
    </div>
    <div class="assertive sr-only" aria-live="assertive" aria-atomic="false">
      @for (t of urgent(); track t.id) {
        <p>{{ t.title }}{{ t.body ? ': ' + t.body : '' }}</p>
      }
    </div>
    <section class="stack" aria-label="Notifications">
      @for (t of service.toasts(); track t.id) {
        <div class="toast" [class]="'toast ' + t.kind">
          <span class="icon" aria-hidden="true">
            @if (t.kind === 'success') {
              <svg viewBox="0 0 24 24" width="20" height="20">
                <circle cx="12" cy="12" r="11" />
                <path d="m7 12.5 3.2 3.2L17 9" />
              </svg>
            } @else {
              <svg viewBox="0 0 24 24" width="20" height="20">
                <circle cx="12" cy="12" r="11" />
                <path d="M12 6.5v7M12 16.5v1" />
              </svg>
            }
          </span>
          <div class="text">
            <p class="title">{{ t.title }}</p>
            @if (t.body) {
              <p class="body">{{ t.body }}</p>
            }
            @if (t.reference) {
              <p class="ref">
                Reference <code>{{ t.reference.slice(0, 8) }}</code>
                <button type="button" class="link" (click)="copy(t)">
                  {{ copied() === t.id ? 'Copied' : 'Copy reference' }}
                </button>
              </p>
            }
          </div>
          <button
            type="button"
            class="close"
            (click)="service.dismiss(t.id)"
            [attr.aria-label]="'Dismiss: ' + t.title"
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
      }
    </section>
  `,
  styles: `
    :host {
      position: fixed;
      top: calc(4.5rem + env(safe-area-inset-top, 0px));
      right: max(1rem, env(safe-area-inset-right, 0px));
      z-index: 1000;
      width: min(26rem, calc(100vw - 2rem));
      max-height: calc(100dvh - 6rem - env(safe-area-inset-top, 0px));
      overflow: auto;
      overscroll-behavior: contain;
      pointer-events: none;
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    .stack {
      display: grid;
      gap: var(--space-2);
      padding: 1px;
    }
    .toast {
      pointer-events: auto;
      display: grid;
      grid-template-columns: auto 1fr auto;
      gap: var(--space-3);
      align-items: start;
      background: var(--surface);
      color: var(--text);
      border: 1px solid var(--border);
      border-left: 0.3rem solid var(--success);
      border-radius: var(--radius-card, 8px);
      box-shadow: var(--elev-3);
      padding: var(--space-3) var(--space-3) var(--space-3) var(--space-4);
      min-width: 0;
      animation: toast-in 0.18s ease-out;
    }
    .toast.error {
      border-left-color: var(--error);
    }
    .toast.warning {
      border-left-color: var(--warning);
    }
    .toast.info {
      border-left-color: var(--info);
    }
    .icon svg {
      display: block;
      fill: var(--success);
      stroke: var(--surface);
      stroke-width: 2.4;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .error .icon svg {
      fill: var(--error);
    }
    .warning .icon svg {
      fill: var(--warning);
      stroke: var(--text);
    }
    .info .icon svg {
      fill: var(--info);
    }
    .icon path {
      fill: none;
    }
    p {
      margin: 0;
    }
    .title {
      font-weight: 700;
      line-height: 1.35;
      overflow-wrap: anywhere;
    }
    .body {
      font-size: var(--text-sm);
      color: var(--text);
      margin-top: 0.25rem;
      line-height: 1.45;
      overflow-wrap: anywhere;
    }
    .ref {
      margin-top: var(--space-1);
      font-size: var(--text-xs);
      color: var(--muted);
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
      align-items: center;
    }
    .link {
      border: 0;
      background: none;
      padding: 0;
      font: inherit;
      font-weight: 700;
      color: var(--link);
      text-decoration: underline;
      cursor: pointer;
    }
    .close {
      border: 0;
      background: none;
      color: var(--muted);
      cursor: pointer;
      width: 2rem;
      height: 2rem;
      display: grid;
      place-items: center;
      border-radius: var(--radius-sm);
      margin: -0.25rem -0.25rem 0 0;
    }
    .close:hover {
      background: var(--bg-alt);
      color: var(--text);
    }
    .close svg {
      stroke: currentColor;
      stroke-width: 2.2;
      stroke-linecap: round;
    }
    @keyframes toast-in {
      /* Movement only, never opacity: a half-transparent toast would fail colour contrast. */
      from {
        transform: translateY(-0.4rem);
      }
      to {
        transform: none;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .toast {
        animation: none;
      }
    }
    @media print {
      :host {
        display: none;
      }
    }
  `,
})
export class ToastHostComponent {
  protected readonly service = inject(ToastService);
  protected readonly copied = signal<number | null>(null);
  protected polite(): readonly Toast[] {
    return this.service.toasts().filter((t) => t.kind === 'success' || t.kind === 'info');
  }
  protected urgent(): readonly Toast[] {
    return this.service.toasts().filter((t) => t.kind === 'error' || t.kind === 'warning');
  }
  protected copy(t: Toast): void {
    const ref = t.reference ?? '';
    void navigator.clipboard
      ?.writeText(ref)
      .then(() => this.copied.set(t.id))
      .catch(() => undefined);
  }
}
