import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  input,
  NgZone,
  output,
  signal,
} from '@angular/core';

export { appendDictated } from './dictation';

/** The parts of the browser's Web Speech API this button uses (not in the DOM typings everywhere). */
interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult:
    | ((e: {
        resultIndex: number;
        results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
      }) => void)
    | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => Recognition;

/** The browser's speech recognition, or null where it has none (Firefox, some locked-down browsers). */
export function speechRecognition(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * CPS-009 / CPS-026 / CPS-033 (client defects 2026-11): speech to text for a free-text field. A
 * toggle button beside the field: press to dictate, press again to stop; each finished phrase is
 * sent to the field (`heard`), which adds it where the worker is typing. It uses the browser's own
 * speech recognition (Web Speech API; nothing is sent to our servers) and is not shown at all where
 * the browser has none. The button states `aria-pressed` and a polite status says when it listens.
 */
@Component({
  selector: 'ccwis-dictation-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (supported) {
      <button
        type="button"
        class="ds-btn small dictate"
        [class.listening]="listening()"
        [attr.aria-pressed]="listening()"
        [attr.aria-label]="(listening() ? 'Stop dictation into ' : 'Dictate into ') + field()"
        [title]="listening() ? 'Stop dictation' : 'Dictate (speech to text)'"
        [disabled]="disabled()"
        (mousedown)="$event.preventDefault()"
        (click)="toggle()"
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
          <path
            fill="currentColor"
            d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"
          />
        </svg>
        <span aria-hidden="true">{{ listening() ? 'Stop' : 'Dictate' }}</span>
      </button>
      <span class="sr-only" role="status" aria-live="polite">{{ status() }}</span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
    }
    .dictate {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
    }
    .dictate.listening {
      color: var(--error-text, var(--error));
      border-color: currentColor;
    }
  `,
})
export class DictationButtonComponent {
  private readonly zone = inject(NgZone);
  /** The field's name, for the button's accessible name ("Dictate into What was learned"). */
  readonly field = input.required<string>();
  readonly disabled = input(false);
  /** A finished phrase, trimmed. */
  readonly heard = output<string>();

  private readonly ctor = speechRecognition();
  protected readonly supported = this.ctor !== null;
  protected readonly listening = signal(false);
  protected readonly status = signal('');
  private recognition: Recognition | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.recognition?.stop());
  }

  protected toggle(): void {
    if (this.listening()) {
      this.recognition?.stop();
      return;
    }
    if (!this.ctor) return;
    const r = new this.ctor();
    r.continuous = true;
    r.interimResults = false;
    r.lang = document.documentElement.lang || navigator.language || 'en-US';
    r.onresult = (e) =>
      this.zone.run(() => {
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const result = e.results[i]!;
          const text = result[0]?.transcript.trim();
          if (result.isFinal && text) this.heard.emit(text);
        }
      });
    r.onerror = (e) =>
      this.zone.run(() =>
        this.status.set(
          e.error === 'not-allowed' || e.error === 'service-not-allowed'
            ? 'Dictation needs permission to use the microphone.'
            : 'Dictation stopped: the speech could not be recognised.',
        ),
      );
    r.onend = () =>
      this.zone.run(() => {
        this.listening.set(false);
        this.recognition = null;
        if (!this.status().startsWith('Dictation needs') && !this.status().startsWith('Dictation stopped:'))
          this.status.set('Dictation stopped.');
      });
    try {
      r.start();
      this.recognition = r;
      this.listening.set(true);
      this.status.set(`Listening. Speak to dictate into ${this.field()}.`);
    } catch {
      this.status.set('Dictation could not start.');
    }
  }
}
