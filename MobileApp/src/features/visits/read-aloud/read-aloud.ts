import type { TextToSpeechEngine } from './types';

/**
 * MOB-VIS-09 (BA1079): notes and reports read aloud with the device's text-to-speech. One reading at
 * a time; pressing the same button again stops it. Long notes (CCWIS allows 20,000 characters) are
 * split below the platform's input limit at paragraph, sentence or word boundaries, and spoken one
 * part after another, so the state knows when the whole text is done.
 */

export const READ_ALOUD_MESSAGES = {
  read: 'Read aloud',
  stop: 'Stop reading',
  reading: 'Reading aloud.',
  stopped: 'Stopped reading.',
  done: 'Finished reading.',
  failed: 'The text could not be read aloud.',
  iosSilent: 'On iPhone and iPad, turn off silent mode to hear it.',
} as const;

export interface ReadAloudState {
  /** What is being read (its key), or null. */
  readonly speaking: string | null;
  /** What was read last, so its button shows the message. */
  readonly last: string | null;
  readonly message: string;
}

/** Splits text into parts of at most `max` characters, at the most natural boundary available. */
export function splitForSpeech(text: string, max: number): string[] {
  const limit = Math.max(1, Math.floor(max));
  const out: string[] = [];
  let rest = text.replace(/\r\n/g, '\n').trim();
  while (rest.length > limit) {
    const window = rest.slice(0, limit + 1);
    let cut = window.lastIndexOf('\n');
    if (cut <= 0) {
      const m = [...window.matchAll(/[.!?;:](?=\s)/g)].pop();
      cut = m?.index !== undefined ? m.index + 1 : -1;
    }
    if (cut <= 0) cut = window.lastIndexOf(' ');
    if (cut <= 0) cut = limit;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out.filter((p) => p.length > 0);
}

export class ReadAloud {
  private state: ReadAloudState = { speaking: null, last: null, message: '' };
  private readonly listeners = new Set<() => void>();
  private run = 0;

  constructor(
    private readonly engine: TextToSpeechEngine,
    private readonly language: () => string,
  ) {}

  getState = (): ReadAloudState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  isSpeaking(key?: string): boolean {
    return this.state.speaking !== null && (key === undefined || this.state.speaking === key);
  }

  /** The button: read `text` aloud, or stop if `key` is being read. */
  async toggle(key: string, text: string): Promise<void> {
    if (this.state.speaking === key) {
      await this.stop();
      return;
    }
    await this.speak(key, text);
  }

  async speak(key: string, text: string): Promise<void> {
    // A new run first, so callbacks of the reading being replaced are ignored.
    const run = ++this.run;
    if (this.state.speaking !== null) await this.engine.stop();
    if (run !== this.run) return;
    const parts = splitForSpeech(text, Math.min(this.engine.maxInputLength(), 4000));
    if (parts.length === 0) {
      this.patch({ speaking: null, last: key, message: '' });
      return;
    }
    this.patch({ speaking: key, last: key, message: READ_ALOUD_MESSAGES.reading });
    this.next(run, parts, 0);
  }

  async stop(): Promise<void> {
    if (this.state.speaking === null) return;
    this.run += 1;
    this.patch({ speaking: null, message: READ_ALOUD_MESSAGES.stopped });
    await this.engine.stop();
  }

  private next(run: number, parts: readonly string[], i: number): void {
    if (run !== this.run) return;
    if (i >= parts.length) {
      this.patch({ speaking: null, message: READ_ALOUD_MESSAGES.done });
      return;
    }
    this.engine.speak(parts[i]!, {
      language: this.language(),
      onDone: () => this.next(run, parts, i + 1),
      onError: () => {
        if (run !== this.run) return;
        this.run += 1;
        this.patch({ speaking: null, message: READ_ALOUD_MESSAGES.failed });
      },
    });
  }

  private patch(p: Partial<ReadAloudState>): void {
    this.state = { ...this.state, ...p };
    for (const l of this.listeners) l();
  }
}
