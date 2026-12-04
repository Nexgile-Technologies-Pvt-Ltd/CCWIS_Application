import type { SpeechErrorCode, SpeechToTextEngine } from './types';

/**
 * MOB-VIS-05: talk-to-text into a narrative field. One dictation at a time for the whole screen: a
 * toggle beside each field starts it, and pressing it again (or starting another field) stops it.
 * Each finished phrase goes to the field's `onHeard`, which adds it where the text ends. The
 * behaviour and messages follow CCWIS's web dictation button
 * (SourceCode/apps/web/src/app/shared/dictation-button.component.ts); the offline handling is the
 * mobile design:
 * - Recognition runs on the device whenever the device can for the language, so dictation works
 *   offline and the audio stays on the phone.
 * - Where it cannot, the device's own recognizer is used while there is a connection.
 * - With neither, dictation does not start and says why; on Android 13+ the offline model can be
 *   downloaded.
 * The audio is never saved to a file (MOB-SEC-01).
 */

export const DICTATION_MESSAGES = {
  listening: (field: string) => `Listening. Speak to dictate into ${field}.`,
  stopped: 'Dictation stopped.',
  needsPermission: 'Dictation needs permission to use the microphone.',
  notRecognised: 'Dictation stopped: the speech could not be recognised.',
  couldNotStart: 'Dictation could not start.',
  // Design: the web has no offline case.
  unavailable: 'Talk-to-text is not available on this device.',
  offlineUnavailable: 'Talk-to-text needs a connection on this device for this language. Type the note, or try again when online.',
  downloadOffer: 'Download speech recognition for offline use',
  downloadStarted: 'The offline speech download has started. Talk-to-text works offline once it finishes.',
} as const;

export type DictationStatus = 'idle' | 'starting' | 'listening' | 'stopping';

export interface DictationState {
  readonly status: DictationStatus;
  /** The field being dictated into (its key), or null. */
  readonly field: string | null;
  /** Words heard but not final yet, shown as a preview. */
  readonly interim: string;
  /** A polite status for screen readers and the screen ("Listening...", errors). */
  readonly message: string;
  /** Whether the current or last session ran on the device. */
  readonly onDevice: boolean | null;
  /** Android 13+ offline model download is possible and would make dictation work offline. */
  readonly offerDownload: boolean;
}

export interface DictationDeps {
  engine: SpeechToTextEngine;
  /** Whether the device has a network connection (expo-network); null when unknown. */
  isConnected(): Promise<boolean | null>;
  /** BCP 47 language for recognition, e.g. en-US. */
  lang(): string;
}

interface Target {
  field: string;
  label: string;
  onHeard: (text: string) => void;
}

/** Errors after which a session that tried on-device recognition is retried with the network. */
const ON_DEVICE_REFUSALS: readonly SpeechErrorCode[] = ['language-not-supported', 'service-not-allowed', 'not-allowed'];

export class Dictation {
  private state: DictationState = { status: 'idle', field: null, interim: '', message: '', onDevice: null, offerDownload: false };
  private readonly listeners = new Set<() => void>();
  private target: Target | null = null;
  private pending = '';
  private heardAny = false;
  private fallbackTried = false;
  private stopRequested = false;
  private error: string | null = null;
  private foreground = true;
  private permissionPending = false;
  private startOnForeground: (() => void) | null = null;
  /** Session counter, so late events of an ended session are ignored. */
  private session = 0;

  constructor(private readonly deps: DictationDeps) {}

  getState = (): DictationState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  isListening(field?: string): boolean {
    return this.state.status !== 'idle' && (field === undefined || this.state.field === field);
  }

  /** The field's toggle: start dictating into it, or stop if it is the one listening. */
  async toggle(field: string, label: string, onHeard: (text: string) => void): Promise<void> {
    if (this.state.status !== 'idle' && this.state.field === field) {
      this.stop();
      return;
    }
    if (this.state.status !== 'idle') this.finish();
    await this.start({ field, label, onHeard });
  }

  /** Stops listening; the recognizer sends its final words before the session ends. */
  stop(): void {
    if (this.state.status === 'idle') return;
    if (this.state.status === 'starting') {
      this.finish();
      return;
    }
    this.stopRequested = true;
    this.patch({ status: 'stopping' });
    this.deps.engine.stop();
  }

  setForeground(active: boolean): void {
    if (this.foreground === active) return;
    this.foreground = active;
    if (!active) {
      // The system permission screen can briefly put the app in the background.
      if (!this.permissionPending) this.finish();
      return;
    }
    const start = this.startOnForeground;
    this.startOnForeground = null;
    start?.();
  }

  /**
   * Ends at once (screen closed, app in the background): words heard so far are kept, then the
   * recognizer is cancelled.
   */
  finish(): void {
    if (this.state.status === 'idle') return;
    this.deliverPending();
    this.session += 1;
    this.target = null;
    this.permissionPending = false;
    this.startOnForeground = null;
    this.deps.engine.abort();
    this.patch({ status: 'idle', field: null, interim: '', message: DICTATION_MESSAGES.stopped });
  }

  /** Android 13+: asks the system to download the offline model for the language. */
  async downloadOffline(): Promise<void> {
    const dl = this.deps.engine.downloadOfflineModel;
    if (!dl) return;
    try {
      await dl.call(this.deps.engine, this.deps.lang());
      this.patch({ offerDownload: false, message: DICTATION_MESSAGES.downloadStarted });
    } catch {
      this.patch({ message: DICTATION_MESSAGES.couldNotStart });
    }
  }

  private async start(target: Target): Promise<void> {
    const lang = this.deps.lang();
    this.target = target;
    this.pending = '';
    this.heardAny = false;
    this.fallbackTried = false;
    this.stopRequested = false;
    this.error = null;
    const session = ++this.session;
    this.patch({ status: 'starting', field: target.field, interim: '', message: '', offerDownload: false });
    try {
      const caps = await this.deps.engine.capabilities(lang);
      if (session !== this.session) return;
      if (!caps.available && !caps.onDevice) return this.refuse(session, DICTATION_MESSAGES.unavailable, false);
      const onDevice = caps.onDevice;
      if (!onDevice) {
        const connected = await this.deps.isConnected();
        if (session !== this.session) return;
        if (connected === false) return this.refuse(session, DICTATION_MESSAGES.offlineUnavailable, caps.canDownloadOffline);
      }
      await this.requestAndLaunch(session, lang, onDevice, !onDevice && caps.canDownloadOffline);
    } catch {
      if (session === this.session) this.refuse(session, DICTATION_MESSAGES.couldNotStart, false);
    }
  }

  private async requestAndLaunch(session: number, lang: string, onDevice: boolean, offerDownload: boolean): Promise<void> {
    this.permissionPending = true;
    try {
      const permission = await this.deps.engine.requestPermission(onDevice);
      if (session !== this.session) return;
      if (permission !== 'granted') return this.refuse(session, DICTATION_MESSAGES.needsPermission, false);
      this.patch({ onDevice, offerDownload });
      const start = () => {
        if (session !== this.session) return;
        try {
          this.launch(session, lang, onDevice);
        } catch {
          this.refuse(session, DICTATION_MESSAGES.couldNotStart, false);
        }
      };
      if (this.foreground) start();
      else this.startOnForeground = start;
    } finally {
      if (session === this.session) this.permissionPending = false;
    }
  }

  private launch(session: number, lang: string, onDevice: boolean): void {
    const engine = this.deps.engine;
    engine.start(
      { lang, onDevice },
      {
        onStart: () => {
          if (session !== this.session || !this.target) return;
          this.patch({ status: this.stopRequested ? 'stopping' : 'listening', message: DICTATION_MESSAGES.listening(this.target.label) });
        },
        onResult: (transcript, isFinal) => {
          if (session !== this.session) return;
          const text = transcript.trim();
          if (isFinal) {
            this.pending = '';
            if (text) {
              this.heardAny = true;
              this.target?.onHeard(text);
            }
            this.patch({ interim: '' });
          } else {
            this.pending = text;
            this.patch({ interim: text });
          }
        },
        onError: (code, _message) => {
          if (session !== this.session) return;
          // Some Android recognizers report a client error when the user taps Stop.
          if (code === 'aborted' || (code === 'client' && this.stopRequested)) return;
          // On-device recognition refused for this language: try the device's network recognizer once.
          if (onDevice && !this.heardAny && !this.fallbackTried && !this.stopRequested && ON_DEVICE_REFUSALS.includes(code)) {
            this.fallbackTried = true;
            this.error = 'fallback';
            return;
          }
          this.error =
            code === 'not-allowed' || code === 'service-not-allowed' ? DICTATION_MESSAGES.needsPermission : DICTATION_MESSAGES.notRecognised;
        },
        onEnd: () => {
          if (session !== this.session) return;
          if (this.error === 'fallback') {
            this.error = null;
            void this.retryWithNetwork(session, lang);
            return;
          }
          this.deliverPending();
          this.target = null;
          this.patch({ status: 'idle', field: null, interim: '', message: this.error ?? DICTATION_MESSAGES.stopped });
        },
      },
    );
  }

  private async retryWithNetwork(session: number, lang: string): Promise<void> {
    try {
      const connected = await this.deps.isConnected();
      if (session !== this.session) return;
      const caps = await this.deps.engine.capabilities(lang).catch(() => null);
      if (session !== this.session) return;
      if (connected === false) return this.refuse(session, DICTATION_MESSAGES.offlineUnavailable, !!caps?.canDownloadOffline);
      await this.requestAndLaunch(session, lang, false, !!caps?.canDownloadOffline);
    } catch {
      this.refuse(session, DICTATION_MESSAGES.couldNotStart, false);
    }
  }

  private refuse(session: number, message: string, offerDownload: boolean): void {
    if (session !== this.session) return;
    this.target = null;
    this.patch({ status: 'idle', field: null, interim: '', message, offerDownload });
  }

  /** Words heard but not finalised when a session ends are kept, so nothing said is lost. */
  private deliverPending(): void {
    const text = this.pending.trim();
    this.pending = '';
    if (text && this.target) {
      this.heardAny = true;
      this.target.onHeard(text);
    }
  }

  private patch(p: Partial<DictationState>): void {
    this.state = { ...this.state, ...p };
    for (const l of this.listeners) l();
  }
}

/** The device's language for recognition (Intl in Hermes), falling back to US English. */
export function deviceLanguage(): string {
  try {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale;
    return /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(locale) && locale.includes('-') ? locale : 'en-US';
  } catch {
    return 'en-US';
  }
}
